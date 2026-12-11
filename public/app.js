const $ = (id) => document.getElementById(id);
const fmtUsd = (v) => v === null || v === undefined ? '—' : '$' + Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 }).format(v);
const fmtNum = (v, d = 2) => v === null || v === undefined ? '—' : Number(v).toFixed(d);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let DATA = null;
let sortKey = 'reserveUsd', sortDir = 'desc';

async function load() {
  try {
    const embedded = $('demo-data');
    DATA = embedded ? JSON.parse(embedded.textContent) : await (await fetch('/api/dashboard')).json();
    render();
  } catch (err) {
    $('meta').innerHTML = `<div class="error">Failed to load dashboard data: ${esc(err.message)}. Is the local server running?</div>`;
  }
}

function render() {
  const d = DATA;
  $('test-banner').hidden = !d.isTestData;
  if (!d.ok) {
    $('meta').innerHTML = `<div class="error"><strong>Data unavailable.</strong> ${esc(d.error)}<br>${esc(d.hint ?? '')}</div>`;
    $('cards').innerHTML = ''; $('insights').textContent = 'No data.'; $('table-wrap').textContent = 'No pools.';
    $('mints').textContent = 'No mint data.'; renderMethod(); return;
  }
  $('meta').textContent = `Mode: ${d.mode}${d.isTestData ? ' (TEST DATA)' : ''} · Generated ${d.generatedAt} · Pool source: ${d.sources.pools} · Cache: ${d.cache?.hit ? `hit, ${Math.round(d.cache.ageMs / 1000)}s old${d.cache.stale ? ' (stale)' : ''}` : 'fresh'}${d.warning ? ' · ' + d.warning : ''}`;
  const t = d.totals;
  $('cards').innerHTML = [
    ['Pools in sample', t.poolCount],
    ['Total reserve (current)', fmtUsd(t.totalReserveUsd)],
    ['Total 24h volume', fmtUsd(t.totalVolume24hUsd)],
    ['Aggregate turnover (vol ÷ reserve)', fmtNum(t.aggregateTurnoverRatio, 3) + '×'],
  ].map(([k, v]) => `<div class="card"><div class="k">${esc(k)}</div><div class="v">${esc(v)}</div></div>`).join('');
  renderInsights(); renderDexOptions(); renderTable(); renderMints(); renderMethod();
}

function renderInsights() {
  const pools = DATA.pools;
  if (!pools.length) { $('insights').textContent = 'Sample is empty — nothing to interpret.'; return; }
  const hot = pools.filter((p) => p.divergence === 'hot-shallow').sort((a, b) => b.divergenceScore - a.divergenceScore);
  const idle = pools.filter((p) => p.divergence === 'deep-idle').sort((a, b) => a.divergenceScore - b.divergenceScore);
  const line = (p) => `<li><strong>${esc(p.name)}</strong> on ${esc(p.dex)} — reserve ${fmtUsd(p.reserveUsd)}, 24h volume ${fmtUsd(p.volume24hUsd)}, turnover ${fmtNum(p.turnoverRatio)}×, divergence ${fmtNum(p.divergenceScore)}</li>`;
  $('insights').innerHTML = `
    <p>${DATA.isTestData ? '<strong>Reading the fixture sample (illustrative only):</strong>' : '<strong>Reading the current sample:</strong>'}
    divergence compares each pool's turnover rank against its reserve rank inside this sample, so it flags relative — not absolute — imbalance.</p>
    <p><span class="badge hot-shallow">Hot but shallow</span> turnover ranks high relative to reserve within this sample.</p>
    <ul>${hot.length ? hot.map(line).join('') : '<li>None in sample.</li>'}</ul>
    <p><span class="badge deep-idle">Deep but idle</span> reserve ranks high relative to turnover within this sample.</p>
    <ul>${idle.length ? idle.map(line).join('') : '<li>None in sample.</li>'}</ul>`;
}

function renderDexOptions() {
  const sel = $('f-dex'); const current = sel.value;
  const dexes = [...new Set(DATA.pools.map((p) => p.dex))].sort();
  sel.innerHTML = '<option value="all">All</option>' + dexes.map((d) => `<option>${esc(d)}</option>`).join('');
  sel.value = dexes.includes(current) ? current : 'all';
}

function filtered() {
  const dex = $('f-dex').value, coin = $('f-coin').value, div = $('f-div').value, min = Number($('f-min').value || 0);
  return DATA.pools.filter((p) =>
    (dex === 'all' || p.dex === dex) &&
    (coin === 'all' || (p.stablecoins ? p.stablecoins.includes(coin) : p.baseSymbol === coin || p.quoteSymbol === coin)) &&
    (div === 'all' || p.divergence === div) &&
    (p.reserveUsd ?? 0) >= min);
}

function renderTable() {
  const rows = [...filtered()].sort((a, b) => {
    const av = a[sortKey], bv = b[sortKey];
    if (av === null || av === undefined) return 1;
    if (bv === null || bv === undefined) return -1;
    const cmp = typeof av === 'string' ? av.localeCompare(bv) : av - bv;
    return sortDir === 'asc' ? cmp : -cmp;
  });
  if (!rows.length) { $('table-wrap').innerHTML = '<p class="note">No pools match the current filters (empty state).</p>'; return; }
  const head = [['name', 'Pool'], ['dex', 'DEX'], ['reserveUsd', 'Reserve (USD)'], ['volume24hUsd', '24h volume (USD)'], ['turnoverRatio', 'Turnover ×'], ['txns24h', 'Txns 24h'], ['divergenceScore', 'Divergence'], ['divergence', 'Signal']];
  $('table-wrap').innerHTML = `<table><thead><tr>${head.map(([k, label]) => `<th data-key="${k}">${label}${sortKey === k ? (sortDir === 'asc' ? ' ↑' : ' ↓') : ''}</th>`).join('')}</tr></thead>
  <tbody>${rows.map((p) => {
    const score = p.divergenceScore;
    const bar = score === null ? '' : `<div class="bar ${score < 0 ? 'neg' : ''}"><i style="left:${score < 0 ? 50 + score * 50 : 50}%;width:${Math.abs(score) * 50}%"></i></div>`;
    return `<tr><td>${esc(p.name)}<br><span class="small">${esc(String(p.address).slice(0, 18))}…</span></td><td>${esc(p.dex)}</td>
    <td>${fmtUsd(p.reserveUsd)}</td><td>${fmtUsd(p.volume24hUsd)}</td><td>${fmtNum(p.turnoverRatio, 3)}</td>
    <td>${p.txns24h === null ? '—' : Intl.NumberFormat('en').format(p.txns24h)}</td>
    <td>${fmtNum(score)} ${bar}</td><td><span class="badge ${esc(p.divergence)}">${esc(p.divergence)}</span></td></tr>`;
  }).join('')}</tbody></table>`;
  document.querySelectorAll('th[data-key]').forEach((th) => th.addEventListener('click', () => {
    const key = th.dataset.key;
    if (sortKey === key) sortDir = sortDir === 'asc' ? 'desc' : 'asc';
    else { sortKey = key; sortDir = key === 'name' || key === 'dex' ? 'asc' : 'desc'; }
    renderTable();
  }));
}

function renderMints() {
  $('mints').innerHTML = `<table><thead><tr><th>Stablecoin</th><th>Mint</th><th>Supply (ui)</th><th>Decimals</th><th>On-chain verified</th></tr></thead>
  <tbody>${DATA.mintSupplies.map((m) => `<tr><td>${esc(m.symbol)}</td><td><code>${esc(m.mint)}</code></td>
  <td>${m.uiSupply === null ? '—' : Intl.NumberFormat('en', { maximumFractionDigits: 2 }).format(m.uiSupply)}</td>
  <td>${esc(m.decimals ?? '—')}</td><td>${m.verifiedOnChain ? 'yes (getTokenSupply)' : DATA.isTestData ? 'no — fixture value' : 'no' + (m.error ? ` (${esc(m.error)})` : '')}</td></tr>`).join('')}</tbody></table>`;
}

function renderMethod() {
  const d = DATA;
  $('method').innerHTML = `
    <ul>
      <li><strong>Sample:</strong> ${esc(d.sample?.description ?? '—')}</li>
      <li><strong>Turnover:</strong> ${esc(d.formulas.turnoverRatio)}</li>
      <li><strong>Divergence:</strong> ${esc(d.formulas.divergenceScore)}</li>
      <li><strong>Reserve history:</strong> ${esc(d.reserveHistory.note)}</li>
      <li><strong>Attribution:</strong> ${esc(d.sources.attribution)}</li>
      <li><strong>Timestamp:</strong> ${esc(d.generatedAt)} (server generation time; upstream pool fields are point-in-time current reserve + trailing 24h volume).</li>
    </ul>`;
}

['f-dex', 'f-coin', 'f-div', 'f-min'].forEach((id) => $(id).addEventListener('input', renderTable));
load();

