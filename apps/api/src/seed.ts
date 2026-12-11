import { writeFileSync } from 'node:fs';
import { q, one, pool } from './db.ts';
import { UPLOAD_DIR as UPLOADS } from './paths.ts';

/**
 * A demo product so a fresh install has something to explore: a lending app with four flows,
 * 60 days of made-up funnel numbers per platform, generated wireframe screens, research notes,
 * ideas and a comment. Everything here is sample data and is labelled as such in the product name.
 */

// Steps are screens. A rate is the share of people on a screen who reach the next one, so a low
// rate means people leave on that screen.
const FLOWS: { name: string; area: string; description: string; steps: string[]; rates: Record<string, number[]>; base: Record<string, number> }[] = [
  {
    name: 'Sign up', area: 'Onboarding', description: 'From first app open to the home screen.',
    steps: ['Welcome', 'Phone number', 'Enter OTP', 'Profile details', 'Home'],
    rates: { android: [0.78, 0.86, 0.74, 0.93], ios: [0.81, 0.88, 0.77, 0.94], web: [0.62, 0.84, 0.7, 0.92] },
    base: { android: 5200, ios: 1400, web: 700 },
  },
  {
    name: 'KYC', area: 'Onboarding', description: 'Identity checks needed before a loan offer.',
    steps: ['KYC intro', 'PAN details', 'Aadhaar OTP', 'Selfie', 'KYC approved'],
    rates: { android: [0.88, 0.87, 0.9, 0.8], ios: [0.9, 0.88, 0.91, 0.55], web: [0.85, 0.84, 0.86, 0.72] },
    base: { android: 2600, ios: 760, web: 260 },
  },
  {
    name: 'Loan application', area: 'Borrow', description: 'From seeing an offer to money in the bank.',
    steps: ['Loan offer', 'Choose amount', 'Bank account', 'Auto-pay setup', 'Agreement', 'Money sent'],
    rates: { android: [0.7, 0.86, 0.92, 0.61, 0.97], ios: [0.73, 0.88, 0.93, 0.64, 0.97], web: [0.66, 0.84, 0.9, 0.58, 0.96] },
    base: { android: 1900, ios: 520, web: 180 },
  },
  {
    name: 'Repayment', area: 'Repay', description: 'Paying an EMI from the reminder.',
    steps: ['Reminder', 'Amount due', 'Payment method', 'Payment done'],
    rates: { android: [0.9, 0.87, 0.81], ios: [0.92, 0.9, 0.84], web: [0.88, 0.85, 0.76] },
    base: { android: 1500, ios: 420, web: 160 },
  },
];

// deterministic pseudo-random numbers, so every install gets the same demo
let seed = 42;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const jitter = (n: number, spread = 0.08) => n * (1 - spread + rnd() * spread * 2);

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

function screenSvg(product: string, flow: string, step: string, index: number, total: number, platform: string): string {
  const action = index === total - 1 ? 'Done' : 'Continue';
  if (platform === 'web') {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="800" viewBox="0 0 1280 800" font-family="Inter, Arial, sans-serif">
<rect width="1280" height="800" fill="#F5F6F8"/><rect width="1280" height="64" fill="#1B2A4A"/>
<text x="40" y="40" fill="#fff" font-size="20" font-weight="700">${esc(product)}</text><text x="1240" y="40" fill="#B8C2D9" font-size="15" text-anchor="end">Help · Account</text>
<rect x="340" y="120" width="600" height="560" rx="16" fill="#fff" stroke="#E1E4EA"/>
<text x="380" y="176" fill="#6B7385" font-size="15">${esc(flow)} · step ${index + 1} of ${total}</text>
<text x="380" y="220" fill="#111" font-size="30" font-weight="700">${esc(step)}</text>
<rect x="380" y="260" width="520" height="14" rx="7" fill="#E9ECF1"/><rect x="380" y="260" width="${Math.round((520 * (index + 1)) / total)}" height="14" rx="7" fill="#2E7D5B"/>
<rect x="380" y="310" width="520" height="52" rx="10" fill="#fff" stroke="#CDD2DB"/><rect x="380" y="382" width="520" height="52" rx="10" fill="#fff" stroke="#CDD2DB"/>
<rect x="380" y="454" width="340" height="14" rx="7" fill="#E9ECF1"/><rect x="380" y="480" width="420" height="14" rx="7" fill="#E9ECF1"/>
<rect x="380" y="590" width="520" height="56" rx="12" fill="#2E7D5B"/><text x="640" y="625" fill="#fff" font-size="18" font-weight="600" text-anchor="middle">${action}</text>
</svg>`;
  }
  const ios = platform === 'ios';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="390" height="844" viewBox="0 0 390 844" font-family="Inter, Arial, sans-serif">
<rect width="390" height="844" fill="#fff"/>
<text x="${ios ? 195 : 24}" y="34" font-size="14" font-weight="600" fill="#111" text-anchor="${ios ? 'middle' : 'start'}">9:41</text>
<rect x="0" y="54" width="390" height="56" fill="#fff"/><text x="${ios ? 195 : 64}" y="88" font-size="17" font-weight="600" fill="#111" text-anchor="${ios ? 'middle' : 'start'}">${esc(flow)}</text>
<path d="M${ios ? 20 : 24} 82l8-8M${ios ? 20 : 24} 82l8 8" stroke="#111" stroke-width="2.5" stroke-linecap="round"/>
<rect x="24" y="124" width="342" height="8" rx="4" fill="#E9ECF1"/><rect x="24" y="124" width="${Math.round((342 * (index + 1)) / total)}" height="8" rx="4" fill="#2E7D5B"/>
<text x="24" y="182" font-size="13" fill="#6B7385">Step ${index + 1} of ${total}</text>
<text x="24" y="216" font-size="26" font-weight="700" fill="#111">${esc(step)}</text>
<rect x="24" y="240" width="300" height="12" rx="6" fill="#E9ECF1"/><rect x="24" y="262" width="240" height="12" rx="6" fill="#E9ECF1"/>
<rect x="24" y="304" width="342" height="54" rx="${ios ? 12 : 6}" fill="#fff" stroke="#CDD2DB"/><rect x="24" y="374" width="342" height="54" rx="${ios ? 12 : 6}" fill="#fff" stroke="#CDD2DB"/>
<rect x="24" y="456" width="342" height="120" rx="12" fill="#F2F7F4"/><rect x="44" y="480" width="220" height="12" rx="6" fill="#CFE3D8"/><rect x="44" y="504" width="280" height="12" rx="6" fill="#CFE3D8"/><rect x="44" y="528" width="180" height="12" rx="6" fill="#CFE3D8"/>
<rect x="24" y="${ios ? 740 : 752}" width="342" height="56" rx="${ios ? 14 : 28}" fill="#2E7D5B"/><text x="195" y="${ios ? 775 : 787}" font-size="17" font-weight="600" fill="#fff" text-anchor="middle">${action}</text>
<text x="195" y="${ios ? 826 : 832}" font-size="11" fill="#9AA1AE" text-anchor="middle">Sample screen · ${platform === 'ios' ? 'iOS' : 'Android'}</text>
</svg>`;
}

export async function seedDemo(orgId: string, ownerId: string) {
  const productName = 'Demo lending app (sample data)';
  const p = await one<{ id: string }>('INSERT INTO products (org_id, name) VALUES ($1, $2) RETURNING id', [orgId, productName]);
  const productId = p!.id;
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const DAYS = 60, SHIPPED_DAYS_AGO = 10;
  const stepIds: Record<string, string> = {};

  for (const f of FLOWS) {
    const fr = await one<{ id: string }>('INSERT INTO flows (product_id, name, area, description, owner_id) VALUES ($1, $2, $3, $4, $5) RETURNING id', [productId, f.name, f.area, f.description, ownerId]);
    const ids: string[] = [];
    for (const [i, s] of f.steps.entries()) {
      const st = await one<{ id: string }>('INSERT INTO flow_steps (flow_id, position, name) VALUES ($1, $2, $3) RETURNING id', [fr!.id, i, s]);
      ids.push(st!.id); stepIds[`${f.name}/${s}`] = st!.id;
      for (const platform of ['android', 'ios', 'web']) {
        const file = `demo-${st!.id}-${platform}.svg`;
        writeFileSync(UPLOADS + file, screenSvg('Demo lending app', f.name, s, i, f.steps.length, platform));
        await q('INSERT INTO step_screens (step_id, platform, image_file) VALUES ($1, $2, $3)', [st!.id, platform, file]);
      }
    }
    const sIds: string[] = [], plats: string[] = [], days: string[] = [], users: number[] = [];
    for (let d = DAYS; d >= 1; d--) {
      const day = new Date(today.getTime() - d * 864e5);
      const weekend = [0, 6].includes(day.getUTCDay()) ? 1.18 : 1;
      for (const platform of ['android', 'ios', 'web']) {
        let n = Math.round(jitter(f.base[platform] * weekend));
        for (const [i, sid] of ids.entries()) {
          if (i > 0) {
            let rate = f.rates[platform][i - 1];
            // the idea shipped on KYC › Selfie lifts iOS from about 57% to about 74%
            if (f.name === 'KYC' && i === 4 && d <= SHIPPED_DAYS_AGO) rate += platform === 'ios' ? 0.17 : 0.03;
            n = Math.round(n * Math.min(0.99, jitter(rate, 0.03)));
          }
          sIds.push(sid); plats.push(platform); days.push(day.toISOString().slice(0, 10)); users.push(n);
        }
      }
    }
    await pool.query(`INSERT INTO step_metrics (step_id, platform, day, users) SELECT * FROM unnest($1::uuid[], $2::text[], $3::date[], $4::int[])`, [sIds, plats, days, users]);
    await q('INSERT INTO imports (flow_id, source, label, rows, created_by) VALUES ($1, $2, $3, $4, $5)', [fr!.id, 'demo', 'Sample data', sIds.length, ownerId]);
  }

  const notes: [string, string, string, string, string | null, 'confirmed' | 'suggested'][] = [
    ['I tried the selfie three times and it kept saying face not clear, so I gave up.', 'usability_test', 'Usability test, participant 4', 'user', 'KYC/Selfie', 'confirmed'],
    ['On iPhone the camera permission popup came and I pressed Don’t Allow by mistake. Then the selfie screen was black.', 'support_ticket', 'Support ticket', 'user', 'KYC/Selfie', 'suggested'],
    ['Why do I need to set up auto-pay before I even get the money?', 'interview', 'Interview P2', 'user', 'Loan application/Auto-pay setup', 'confirmed'],
    ['The OTP took more than a minute to arrive and the timer had run out.', 'review', 'Play Store review, 2 stars', 'user', 'Sign up/Enter OTP', 'suggested'],
    ['PAN screen did not accept my PAN in small letters.', 'review', 'App Store review, 1 star', 'user', 'KYC/PAN details', 'suggested'],
    ['I was not sure which bank account the money would go to.', 'interview', 'Interview P5', 'user', 'Loan application/Bank account', 'confirmed'],
    ['Two of three competitors let people set up auto-pay after the loan is disbursed, before the first EMI.', 'competitor', 'Competitor teardown', 'market', 'Loan application/Auto-pay setup', 'confirmed'],
    ['UPI is the preferred way to repay small EMIs.', 'report', 'Payments market report', 'market', null, 'confirmed'],
  ];
  for (const [text, source_type, source_label, kind, step, status] of notes) {
    const sid = step ? stepIds[step] : null;
    await q('INSERT INTO notes (product_id, step_id, kind, source_type, source_label, text, status, reason, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [productId, sid, kind, source_type, source_label, text, sid ? status : 'unlinked', status === 'suggested' ? `mentions “${step!.split('/')[1].split(' ').find((w) => text.toLowerCase().includes(w.toLowerCase()))}”` : null, ownerId]);
  }

  const shipped = new Date(today.getTime() - SHIPPED_DAYS_AGO * 864e5).toISOString();
  await q(`INSERT INTO ideas (step_id, statement, expected, status, shipped_at, created_by) VALUES ($1, $2, $3, 'shipped', $4, $5)`,
    [stepIds['KYC/Selfie'], 'If we show a face outline and a lighting tip before the camera opens, more iOS users will pass the selfie, because most failures are “face not clear”.', 'iOS selfie pass rate above 70%', shipped, ownerId]);
  await q(`INSERT INTO ideas (step_id, statement, expected, status, created_by) VALUES ($1, $2, $3, 'designing', $4)`,
    [stepIds['Loan application/Auto-pay setup'], 'If we explain why auto-pay is needed and show the first EMI date, fewer people will stop at auto-pay.', 'Auto-pay step drop under 30%', ownerId]);

  const kyc = await one<{ id: string }>("SELECT id FROM flows WHERE product_id = $1 AND name = 'KYC'", [productId]);
  await q(`INSERT INTO comments (product_id, target_type, target_id, body, author_id) VALUES ($1, 'flow', $2, $3, $4)`,
    [productId, kyc!.id, 'The selfie drop is mostly iOS. Can we check what happens when people deny camera permission?', ownerId]);
  await q('INSERT INTO activity (product_id, actor_id, summary) VALUES ($1, $2, $3)', [productId, ownerId, 'added the demo lending app with sample data']);
  return productId;
}
