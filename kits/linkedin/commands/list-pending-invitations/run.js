const SEL = '[data-testid="lazy-column"] [role="listitem"]';
await kit.waitFor(SEL, 20000);
let total;
const lab = Array.from(document.querySelectorAll('label')).find(l => /^\s*Focused\s+\d+/i.test(l.innerText || l.textContent || ''));
if (lab) total = parseInt((lab.innerText || lab.textContent).match(/(\d+)/)[1], 10);
const res = await kit.loadAll(SEL, total ? { total } : {});
const items = res.items && res.items.length ? res.items : Array.from(document.querySelectorAll(SEL));
const out = [];
const seen = new Set();
for (const el of items) {
  const strong = el.querySelector('strong');
  const name = strong ? (strong.innerText || strong.textContent || '').trim() : '';
  if (!name) continue;
  const link = (strong && strong.closest('a[href]')) || el.querySelector('a[href*="/in/"]') || el.querySelector('a[href]');
  const href = link ? link.getAttribute('href') : '';
  const key = href || name;
  if (seen.has(key)) continue;
  seen.add(key);
  const ps = Array.from(el.querySelectorAll('p')).filter(p => !p.querySelector('strong')).map(p => (p.innerText || p.textContent || '').trim()).filter(Boolean);
  const mutual = ps.find(t => /mutual connection/i.test(t)) || '';
  const headline = ps.find(t => !/mutual connection/i.test(t) && !/wants to connect/i.test(t)) || '';
  out.push({ name, headline, mutual, profile: href ? new URL(href, location.origin).href : '' });
}
const result = { count: out.length, invitations: out };
if (total) result.pageTotal = total;
if (res.complete === false || (total && out.length < total)) result.note = 'list may be incomplete: loaded ' + out.length + (total ? ' of ' + total : '');
return result;
