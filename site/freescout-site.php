<?php
/*
 * FreeScout's site, as the Webship Workspace's FreeScout plugin keeps it: its administrator, its mailboxes and users,
 * its sample conversations, its counts, the clean-up after a test run, and the work of the dashboard's tracker as the
 * person's own user. Every verb boots FreeScout's own Laravel application and uses its own models (User, Mailbox,
 * Customer, Conversation, Thread) and its own hasher, and reads its input as JSON on stdin, so no password ever reaches
 * a command line; nothing it prints carries one.
 *
 *   php freescout-site.php <verb> <FreeScout root> < input.json
 *
 * Written by the FreeScout builder of the Webship Workspace; build again rather than editing by hand.
 */
if (PHP_SAPI !== 'cli') { exit(1); }
$verb = $argv[1] ?? '';
$root = rtrim($argv[2] ?? '', '/');
if (!is_file("$root/artisan") || !is_file("$root/bootstrap/app.php")) { fwrite(STDERR, "usage: freescout-site.php <verb> <FreeScout root> < input.json\n"); exit(2); }
$raw = stream_get_contents(STDIN);
$in = strlen(trim((string) $raw)) ? json_decode($raw, true) : array();
if (!is_array($in)) { site_fail('its input is not JSON'); }

chdir($root);
require "$root/vendor/autoload.php";
$app = require "$root/bootstrap/app.php";
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

use App\Conversation;
use App\Customer;
use App\Mailbox;
use App\Thread;
use App\User;

const SITE_TEST_PREFIX = 'Webship test';

function site_fail($message) { fwrite(STDERR, "freescout-site.php: $message\n"); exit(1); }
function say($line) { echo $line, "\n"; }
function out($data) { echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE), "\n"; }

function mailbox_named($name) {
  $mailbox = Mailbox::where('name', $name)->first();
  if (!$mailbox) site_fail("no mailbox '$name'");
  return $mailbox;
}

/** A user of FreeScout, made or brought back to its values; its password set only when it differs. */
function save_user($a, $role) {
  $user = User::where('email', $a['email'])->first();
  $made = false;
  if (!$user) { $user = new User(); $made = true; }
  $user->first_name = $a['first'];
  $user->last_name = $a['last'];
  $user->email = $a['email'];
  $user->role = $role;
  $user->status = User::STATUS_ACTIVE;
  $user->invite_state = User::INVITE_STATE_ACTIVATED;
  $changed = false;
  if (strlen($a['password'] ?? '') && ($made || !\Hash::check($a['password'], (string) $user->password))) {
    $user->password = \Hash::make($a['password']);
    $changed = true;
  }
  $user->save();
  return array($user, $made, $changed);
}

/* admin: {"email", "password", "first", "last"}: FreeScout's administrator, as its installer makes it. */
function admin($in) {
  foreach (array('email', 'password', 'first', 'last') as $k) { if (!strlen($in[$k] ?? '')) site_fail("the administrator without its $k"); }
  list($user, $made, $changed) = save_user($in, User::ROLE_ADMIN);
  say(sprintf('Administrator %s: %s%s.', $user->email, $made ? 'made' : 'there', $changed ? ', its password set' : ''));
}

/*
 * mailboxes: {"mailboxes": [{"name", "email"}]}: the mailboxes, made once, with FreeScout's own folders (its observer
 * makes them).
 */
function mailboxes($in) {
  foreach (($in['mailboxes'] ?? array()) as $m) {
    $mailbox = Mailbox::where('name', $m['name'])->first();
    if ($mailbox) { say("Mailbox {$m['name']}: there."); continue; }
    $mailbox = new Mailbox();
    $mailbox->name = $m['name'];
    $mailbox->email = $m['email'];
    $mailbox->save();
    say("Mailbox {$m['name']} ({$m['email']}): made.");
  }
}

/*
 * accounts: {"accounts": [{"login", "email", "password", "first", "last", "role": "admin"|"user", "mailboxes": [...]}]}:
 * the users and the mailboxes each may work, and no other (an administrator sees every mailbox).
 */
function accounts($in) {
  foreach (($in['accounts'] ?? array()) as $a) {
    foreach (array('email', 'first', 'last', 'role') as $k) { if (!strlen($a[$k] ?? '')) site_fail("an account without its $k"); }
    list($user, $made, $changed) = save_user($a, $a['role'] === 'admin' ? User::ROLE_ADMIN : User::ROLE_USER);
    $wanted = array();
    foreach (($a['mailboxes'] ?? array()) as $name) { $wanted[] = mailbox_named($name)->id; }
    foreach (Mailbox::all() as $mailbox) {
      $ids = $mailbox->users()->pluck('users.id')->all();
      $has = in_array($user->id, $ids);
      $should = in_array($mailbox->id, $wanted);
      if ($has !== $should) {
        $ids = $should ? array_merge($ids, array($user->id)) : array_values(array_diff($ids, array($user->id)));
        $mailbox->users()->sync($ids);
        $mailbox->syncPersonalFolders($ids);
      }
    }
    say(sprintf('User %s (%s; %s): %s%s.', $a['email'], $a['role'], implode(', ', $a['mailboxes'] ?? array()) ?: 'no mailbox',
      $made ? 'made' : 'there', $changed ? ', its password set' : ''));
  }
}

/* cancel: {"emails": [...]}: the users made disabled (they cannot log in); their work stays. */
function cancel($in) {
  foreach (($in['emails'] ?? array()) as $email) {
    $user = User::where('email', $email)->first();
    if (!$user) { say("$email: not there."); continue; }
    $user->status = User::STATUS_DISABLED;
    $user->save();
    say("User $email: disabled.");
  }
}

function customer_of($email, $first, $last) {
  $customer = Customer::create($email, array('first_name' => $first, 'last_name' => $last));
  if (!$customer) site_fail("the customer $email could not be made");
  return $customer;
}

/*
 * A conversation of a customer's email in a mailbox, as FreeScout makes one from a message (Conversation::create):
 * the customer's message first, then the replies and notes of users, its assignee and its status.
 */
function make_conversation($c) {
  $mailbox = mailbox_named($c['mailbox']);
  $customer = customer_of($c['email'], $c['first'] ?? '', $c['last'] ?? '');
  $made = Conversation::create(
    array('type' => Conversation::TYPE_EMAIL, 'subject' => $c['subject'], 'mailbox_id' => $mailbox->id,
      'source_type' => Conversation::SOURCE_TYPE_EMAIL, 'source_via' => Conversation::PERSON_CUSTOMER, 'status' => Conversation::STATUS_ACTIVE),
    array(array('type' => Thread::TYPE_CUSTOMER, 'body' => $c['message'], 'customer_id' => $customer->id)),
    $customer
  );
  // FreeScout answers with the conversation and its first thread.
  $conversation = is_array($made) ? ($made['conversation'] ?? null) : null;
  if (!$conversation || !$conversation->id) site_fail("the conversation '{$c['subject']}' could not be made");
  return Conversation::find($conversation->id);
}

function user_by_email($email) {
  $user = User::where('email', $email)->first();
  if (!$user) site_fail("no user $email");
  return $user;
}

function add_thread($conversation, $user, $type, $body) {
  $thread = Thread::createExtended(array('type' => $type, 'body' => $body, 'user_id' => $user->id, 'created_by_user_id' => $user->id), $conversation, null, false);
  if (!$thread) site_fail("a thread on #{$conversation->number} could not be made");
  $conversation->last_reply_at = now();
  $conversation->save();
}

const STATUSES = array('active' => Conversation::STATUS_ACTIVE, 'pending' => Conversation::STATUS_PENDING, 'closed' => Conversation::STATUS_CLOSED, 'spam' => Conversation::STATUS_SPAM);

/*
 * sample: {"conversations": [{"subject", "mailbox", "email", "first", "last", "message", "assignee", "replies":
 * [{"by", "text"}], "notes": [{"by", "text"}], "status"}]}: once; a conversation of the same subject there is left alone.
 */
function sample($in) {
  foreach (($in['conversations'] ?? array()) as $c) {
    if (Conversation::where('subject', $c['subject'])->where('state', Conversation::STATE_PUBLISHED)->count()) { say("Conversation '{$c['subject']}': there."); continue; }
    $conversation = make_conversation($c);
    foreach (($c['replies'] ?? array()) as $r) { add_thread($conversation, user_by_email($r['by']), Thread::TYPE_MESSAGE, $r['text']); }
    foreach (($c['notes'] ?? array()) as $n) { add_thread($conversation, user_by_email($n['by']), Thread::TYPE_NOTE, $n['text']); }
    $conversation = Conversation::find($conversation->id);
    if (!empty($c['assignee'])) { $conversation->changeUser(user_by_email($c['assignee'])->id, user_by_email($c['by_user'] ?? $c['assignee'])); }
    // A user's reply leaves a conversation pending, as FreeScout does: the status the sample asks for is set after.
    $status = $c['status'] ?? 'active';
    if ((int) $conversation->status !== STATUSES[$status]) {
      $by = $c['by_user'] ?? ($c['assignee'] ?? (($c['replies'][0]['by'] ?? null) ?: User::where('role', User::ROLE_ADMIN)->first()->email));
      $conversation->changeStatus(STATUSES[$status], user_by_email($by));
    }
    $conversation = Conversation::find($conversation->id);
    say(sprintf('Conversation #%d (%s, %s%s): %s', $conversation->number, array_search((int) $conversation->status, STATUSES), $conversation->mailbox->name,
      $conversation->user ? ', ' . $conversation->user->email : '', $conversation->subject));
  }
  \Artisan::call('freescout:update-folder-counters');
}

function counts($in) {
  $threads = function ($type) { return Thread::where('type', $type)->where('state', Thread::STATE_PUBLISHED)->count(); };
  out(array(
    'conversations' => Conversation::where('state', Conversation::STATE_PUBLISHED)->count(),
    'active' => Conversation::where('state', Conversation::STATE_PUBLISHED)->where('status', Conversation::STATUS_ACTIVE)->count(),
    'messages' => $threads(Thread::TYPE_CUSTOMER),
    'replies' => $threads(Thread::TYPE_MESSAGE),
    'notes' => $threads(Thread::TYPE_NOTE),
    'users' => User::where('type', User::TYPE_USER)->where('status', '!=', User::STATUS_DELETED)->count(),
    'customers' => Customer::count(),
    'mailboxes' => Mailbox::count(),
  ));
}

function site_list($in) {
  foreach (Conversation::where('state', Conversation::STATE_PUBLISHED)->orderBy('id')->get() as $c) {
    say(sprintf('Conversation #%d (%s, %s%s): %s', $c->number, array_search((int) $c->status, STATUSES), $c->mailbox->name,
      $c->user ? ', ' . $c->user->email : '', $c->subject));
  }
}

/*
 * tidy: the conversations a test run left ("Webship test …"), deleted for good with FreeScout's own removal, and the
 * customers a test run made (webship.…@example.com) once they have no conversation.
 */
function tidy($in) {
  $gone = 0;
  foreach (Conversation::where('subject', 'like', SITE_TEST_PREFIX . '%')->get() as $c) {
    $number = $c->number; $subject = $c->subject;
    $c->deleteForever();
    say("Removed conversation #$number: $subject");
    $gone++;
  }
  foreach (Customer::all() as $customer) {
    $email = (string) $customer->getMainEmail();
    // A test run's customers (webship.…@example.com), and a user's own address made a customer by a conversation the
    // tracker started from it: once they have no conversation left.
    $test = preg_match('/^webship\.[a-z0-9.-]+@example\.com$/', $email);
    if (!$test && !User::where('email', $email)->exists()) continue;
    if (Conversation::where('customer_id', $customer->id)->count()) continue;
    $customer->deleteCustomer();
    say("Removed customer $email");
    $gone++;
  }
  \Artisan::call('freescout:update-folder-counters');
  if (!$gone) say('Nothing a test run left.');
}

// ---------------------------------------------------------------------------------------------------------------------
// The tracker's work, as the person's own user: its email address and password come in the input and FreeScout's
// hasher checks them first (an active user, its password). What a user may not see or change, FreeScout's own policies
// refuse (view, update). Each verb prints one line of JSON; a refusal is an answer, not a failure.
// ---------------------------------------------------------------------------------------------------------------------

function refuse($message) { out(array('ok' => false, 'error' => $message)); exit(0); }

function user_of($in) {
  $email = (string) ($in['email'] ?? '');
  $password = (string) ($in['password'] ?? '');
  $user = strlen($email) ? User::where('email', $email)->first() : null;
  if (!$user || (int) $user->status !== User::STATUS_ACTIVE || !strlen($password) || !\Hash::check($password, (string) $user->password)) {
    refuse('FreeScout does not know this user with this password, or the user is not active');
  }
  \Auth::setUser($user);
  return $user;
}

function person_of_user($user) {
  if (!$user) return null;
  return array('name' => (string) $user->getFullName(), 'email' => (string) $user->email, 'kind' => 'user',
    'standing' => $user->isAdmin() ? 'owner' : 'member');
}
function person_of_customer($customer) {
  if (!$customer) return null;
  return array('name' => trim((string) $customer->getFullName()) ?: (string) $customer->getMainEmail(), 'email' => (string) $customer->getMainEmail(),
    'kind' => 'customer', 'standing' => 'outside');
}

function status_name($status) { return (string) array_search((int) $status, STATUSES); }

function conversation_row($c) {
  return array(
    'number' => (string) $c->number, 'id' => (int) $c->id, 'subject' => (string) $c->subject,
    'status' => status_name($c->status), 'mailbox' => (string) $c->mailbox->name,
    'assignee' => person_of_user($c->user), 'customer' => person_of_customer($c->customer),
    'created' => \Carbon\Carbon::parse($c->created_at)->toIso8601ZuluString(), 'updated' => \Carbon\Carbon::parse($c->updated_at)->toIso8601ZuluString(),
  );
}

function conversation_for($user, $in, $ability = 'view') {
  $number = preg_replace('/^#/', '', (string) ($in['number'] ?? ''));
  if (!preg_match('/^[0-9]{1,10}$/', $number)) refuse("not a conversation number: $number");
  // The number FreeScout shows: the id, unless its custom numbering is on (numberFieldName says which field).
  $c = Conversation::where(Conversation::numberFieldName(), (int) $number)->where('state', Conversation::STATE_PUBLISHED)->first();
  if (!$c || !\Gate::forUser($user)->allows('view', $c)) refuse("#$number is not a conversation this user can open");
  if ($ability !== 'view' && !\Gate::forUser($user)->allows($ability, $c)) refuse("FreeScout does not let this user change #$number");
  return $c;
}

function mailbox_for($user, $name) {
  $mailbox = Mailbox::where('name', (string) $name)->first();
  if (!$mailbox || !\Gate::forUser($user)->allows('view', $mailbox)) refuse('no mailbox of that name this user works in');
  return $mailbox;
}

function work_who($in) {
  $user = user_of($in);
  out(array('ok' => true, 'user' => person_of_user($user), 'mailboxes' => $user->mailboxesCanView()->pluck('name')->sort()->values()->all()));
}

function work_mailboxes_of($in) {
  $user = user_of($in);
  out(array('ok' => true, 'mailboxes' => $user->mailboxesCanView()->pluck('name')->sort()->values()->all()));
}

function work_users_of($in) {
  $user = user_of($in);
  $mailbox = mailbox_for($user, $in['mailbox'] ?? '');
  $people = array();
  foreach ($mailbox->usersAssignable() as $u) { $people[] = person_of_user($u); }
  out(array('ok' => true, 'users' => $people));
}

function work_conversations($in) {
  $user = user_of($in);
  $mailbox = mailbox_for($user, $in['mailbox'] ?? '');
  $q = Conversation::where('mailbox_id', $mailbox->id)->where('state', Conversation::STATE_PUBLISHED)
    ->whereIn('status', array(Conversation::STATUS_ACTIVE, Conversation::STATUS_PENDING));
  $view = (string) ($in['view'] ?? 'open');
  if ($view === 'mine') {
    $q->where('user_id', $user->id);
  } elseif ($view === 'assigned') {
    $who = trim((string) ($in['who'] ?? ''));
    $agent = strcasecmp($who, 'me') ? User::where('email', $who)->first() : $user;
    if (!$agent) refuse("$who is not a user of the help desk");
    $q->where('user_id', $agent->id);
  } elseif ($view === 'query') {
    $words = trim((string) ($in['text'] ?? ''));
    if (strlen($words)) {
      $q->where(function ($w) use ($words) { $w->where('subject', 'like', '%' . $words . '%')->orWhere(Conversation::numberFieldName(), (int) ltrim($words, '#')); });
    }
  }
  $limit = max(1, min(100, (int) ($in['limit'] ?? 50)));
  $rows = array();
  foreach ($q->orderBy('updated_at', 'desc')->limit($limit)->get() as $c) {
    if (\Gate::forUser($user)->allows('view', $c)) $rows[] = conversation_row($c);
  }
  out(array('ok' => true, 'conversations' => $rows));
}

function work_conversation($in) {
  $user = user_of($in);
  $c = conversation_for($user, $in);
  $row = conversation_row($c);
  $entries = array();
  foreach ($c->threads()->where('state', Thread::STATE_PUBLISHED)->orderBy('created_at')->orderBy('id')->get() as $t) {
    $type = (int) $t->type;
    if (!in_array($type, array(Thread::TYPE_CUSTOMER, Thread::TYPE_MESSAGE, Thread::TYPE_NOTE))) continue;
    $author = $type === Thread::TYPE_CUSTOMER ? person_of_customer($t->customer) : person_of_user($t->created_by_user ?? $t->user);
    $entries[] = array('type' => $type === Thread::TYPE_CUSTOMER ? 'message' : ($type === Thread::TYPE_MESSAGE ? 'reply' : 'note'),
      'author' => $author ?: array('name' => 'unknown', 'standing' => 'unknown'),
      'body' => trim(html_entity_decode(strip_tags(str_ireplace(array('<br>', '<br/>', '<br />', '</p>', '</div>'), "\n", (string) $t->body)), ENT_QUOTES)),
      'created' => \Carbon\Carbon::parse($t->created_at)->toIso8601ZuluString());
  }
  $row['entries'] = $entries;
  out(array('ok' => true, 'conversation' => $row));
}

function work_reply($in) {
  $user = user_of($in);
  $c = conversation_for($user, $in, 'update');
  $text = trim((string) ($in['text'] ?? ''));
  if (!strlen($text)) refuse('a reply needs its text');
  add_thread($c, $user, Thread::TYPE_MESSAGE, nl2br(e($text)));
  out(array('ok' => true, 'number' => (string) $c->number));
}

function work_note($in) {
  $user = user_of($in);
  $c = conversation_for($user, $in, 'update');
  $text = trim((string) ($in['text'] ?? ''));
  if (!strlen($text)) refuse('a note needs its text');
  add_thread($c, $user, Thread::TYPE_NOTE, nl2br(e($text)));
  out(array('ok' => true, 'number' => (string) $c->number));
}

function work_status($in) {
  $user = user_of($in);
  $c = conversation_for($user, $in, 'update');
  $name = strtolower((string) ($in['status'] ?? ''));
  if (!isset(STATUSES[$name])) refuse("not a status of a conversation: $name");
  $c->changeStatus(STATUSES[$name], $user);
  out(array('ok' => true, 'number' => (string) $c->number, 'status' => $name));
}

function work_assign($in) {
  $user = user_of($in);
  $c = conversation_for($user, $in, 'update');
  $who = trim((string) ($in['to'] ?? ''));
  $agent = strcasecmp($who, 'me') ? User::where('email', $who)->first() : $user;
  if (!$agent || (int) $agent->status !== User::STATUS_ACTIVE) refuse("$who is not an active user of the help desk");
  if (!$agent->hasAccessToMailbox($c->mailbox_id) && !$agent->isAdmin()) refuse("$who does not work the mailbox " . $c->mailbox->name);
  $c->changeUser($agent->id, $user);
  out(array('ok' => true, 'number' => (string) $c->number, 'assignee' => person_of_user($agent)));
}

/* create: a conversation in the mailbox, from the user's own address as its customer (no mail goes out). */
function work_create($in) {
  $user = user_of($in);
  $mailbox = mailbox_for($user, $in['mailbox'] ?? '');
  $subject = trim((string) ($in['subject'] ?? ''));
  if (!strlen($subject)) refuse('a conversation needs its subject');
  $c = make_conversation(array('subject' => $subject, 'mailbox' => $mailbox->name, 'email' => $user->email,
    'first' => $user->first_name, 'last' => $user->last_name, 'message' => nl2br(e((string) ($in['body'] ?? $subject)))));
  out(array('ok' => true, 'number' => (string) $c->number));
}

$verbs = array('admin' => 'admin', 'mailboxes' => 'mailboxes', 'accounts' => 'accounts', 'cancel' => 'cancel',
  'sample' => 'sample', 'counts' => 'counts', 'list' => 'site_list', 'tidy' => 'tidy',
  'who' => 'work_who', 'mailboxes-of' => 'work_mailboxes_of', 'users-of' => 'work_users_of',
  'conversations' => 'work_conversations', 'conversation' => 'work_conversation', 'reply' => 'work_reply',
  'note' => 'work_note', 'status' => 'work_status', 'assign' => 'work_assign', 'create' => 'work_create');
if (!isset($verbs[$verb])) site_fail("no verb '$verb' (" . implode(', ', array_keys($verbs)) . ')');
call_user_func($verbs[$verb], $in);
