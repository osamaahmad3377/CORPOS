<?php

namespace App\Console\Commands;

use App\Models\Setting;
use App\Models\User;
use App\Services\ActivityLogger;
use App\Support\Businesses;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;

/**
 * Shop logins for NextCore support (license server).
 *
 *   pos:logins          prints every business on this computer with its
 *                       admin users (name, email) — no passwords
 *   pos:logins --apply  reads one change from stdin and applies it:
 *                       { business_id, user_id, user_email, new_email?,
 *                         new_password?, temporary? }
 *
 * The desktop app only passes changes that are signed by the license
 * server for this computer. Prints one JSON line.
 */
class PosLogins extends Command
{
    protected $signature = 'pos:logins {--apply : Apply a login change read from stdin}';

    protected $description = 'List shop admin logins, or apply a login change from NextCore support';

    private const MAX_USERS = 10;

    public function handle(): int
    {
        try {
            $out = $this->option('apply') ? $this->apply() : $this->listAll();
        } catch (\Throwable $e) {
            $out = ['ok' => false, 'error' => $e->getMessage()];
        }
        $this->line(json_encode($out, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));

        return ($out['ok'] ?? false) ? self::SUCCESS : self::FAILURE;
    }

    private function listAll(): array
    {
        if (! Schema::hasTable('users')) {
            return ['ok' => true, 'installed' => false, 'businesses' => []];
        }
        $businesses = [];
        foreach (array_keys(Businesses::all()) as $id) {
            try {
                $businesses[] = Businesses::within($id, fn () => [
                    'id' => $id,
                    'name' => (string) (Setting::where('key', 'shop.name')->value('value') ?? ''),
                    'users' => User::query()
                        ->join('roles', 'roles.id', '=', 'users.role_id')
                        ->where('roles.name', 'Admin')
                        ->orderBy('users.id')
                        ->limit(self::MAX_USERS)
                        ->get(['users.id', 'users.name', 'users.email', 'users.is_active'])
                        ->map(fn ($u) => ['id' => $u->id, 'name' => $u->name, 'email' => $u->email, 'active' => (bool) $u->is_active])
                        ->all(),
                ]);
            } catch (\Throwable $e) {
                // a damaged extra business must not hide the others
            }
        }

        return ['ok' => true, 'installed' => true, 'businesses' => $businesses];
    }

    private function apply(): array
    {
        $change = json_decode((string) stream_get_contents(STDIN), true);
        if (! is_array($change) || ! isset($change['business_id'], $change['user_id'], $change['user_email'])) {
            return ['ok' => false, 'error' => 'The change is incomplete.'];
        }
        $newEmail = isset($change['new_email']) ? trim((string) $change['new_email']) : '';
        $newPassword = isset($change['new_password']) ? (string) $change['new_password'] : '';
        if ($newEmail === '' && $newPassword === '') {
            return ['ok' => false, 'error' => 'Nothing to change.'];
        }
        if ($newEmail !== '' && ! filter_var($newEmail, FILTER_VALIDATE_EMAIL)) {
            return ['ok' => false, 'error' => 'The new email is not valid.'];
        }
        if (! Businesses::path((int) $change['business_id'])) {
            return ['ok' => false, 'error' => 'That shop is not on this computer any more.'];
        }

        return Businesses::within((int) $change['business_id'], function () use ($change, $newEmail, $newPassword) {
            // the same person the license server saw: id and email must match
            $user = User::where('id', (int) $change['user_id'])
                ->whereRaw('lower(email) = ?', [mb_strtolower(trim((string) $change['user_email']))])
                ->first();
            if (! $user) {
                return ['ok' => false, 'error' => 'That user was not found in the shop (deleted, or the email was changed).'];
            }
            if ($newEmail !== '' && User::withTrashed()->whereRaw('lower(email) = ?', [mb_strtolower($newEmail)])->where('id', '!=', $user->id)->exists()) {
                return ['ok' => false, 'error' => "The email {$newEmail} is already used by another user in this shop."];
            }

            $updates = ['failed_login_attempts' => 0, 'locked_until' => null];
            $what = [];
            if ($newEmail !== '' && strcasecmp($newEmail, $user->email) !== 0) {
                $updates['email'] = $newEmail;
                $what[] = "email {$user->email} -> {$newEmail}";
            }
            if ($newPassword !== '') {
                $updates['password'] = Hash::make($newPassword);
                $updates['must_change_password'] = (bool) ($change['temporary'] ?? false);
                $what[] = ($change['temporary'] ?? false) ? 'temporary password' : 'new password';
            }
            $user->forceFill($updates)->save();
            $user->tokens()->delete(); // log out everywhere

            ActivityLogger::log(null, 'update', 'users', "Login of {$user->name} changed by NextCore support: ".(implode(', ', $what) ?: 'unlocked').'.');

            return ['ok' => true, 'email' => $user->email];
        });
    }
}
