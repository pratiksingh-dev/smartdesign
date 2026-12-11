/**
 * Sets a new password for a SmartDesign login, or lists the logins.
 * Stop `npm start` first: the built-in database is used by one program at a time.
 *
 *   npm run reset-password                      (lists the logins)
 *   npm run reset-password -- you@company.com   (asks for the new password)
 */
import { createInterface } from 'node:readline/promises';
import { pool, q } from '../apps/api/src/db.ts';
import { hashPassword } from '../apps/api/src/auth.ts';

async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  const users = await q<{ email: string; name: string }>('SELECT email, name FROM users ORDER BY created_at');
  if (!email) {
    console.log(users.length ? 'Logins:\n' + users.map((u) => `  ${u.email}  (${u.name})`).join('\n') : 'No logins yet: open http://localhost:5173 to create the first one.');
    console.log('\nTo set a new password: npm run reset-password -- <email>');
    return;
  }
  if (!users.some((u) => u.email.toLowerCase() === email)) throw new Error(`No login with the email ${email}. Run npm run reset-password to list them.`);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const pw = (await rl.question('New password (at least 8 characters): ')).trim();
  rl.close();
  if (pw.length < 8) throw new Error('The password needs at least 8 characters.');
  await q('UPDATE users SET password_hash = $1 WHERE lower(email) = $2', [hashPassword(pw), email]);
  console.log(`Password changed for ${email}. Start SmartDesign again with npm start and log in.`);
}

main().then(() => pool.end()).catch(async (e) => { console.error(e.message); await pool.end().catch(() => {}); process.exit(1); });
