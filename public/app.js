import * as pdfjs from '/pdf.mjs';

pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.mjs';
const $ = id => document.getElementById(id);
let items = [];
let current = null;
let pdf = null;
let renderTask = null;
let renderVersion = 0;
let selection = 0;
let revision = 0;
let saveQueue = Promise.resolve();
let notesTimer;

function status(message) { $('status').textContent = message; }
async function request(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || 'Something went wrong.');
  }
  return response.json();
}
function showError(error) { status(error.message); }

function drawLibrary() {
  $('count').textContent = `${items.length} ${items.length === 1 ? 'pattern' : 'patterns'}`;
  $('library-list').replaceChildren();
  for (const item of items) {
    const button = document.createElement('button');
    button.className = `pattern${current?.id === item.id ? ' selected' : ''}`;
    const name = document.createElement('strong');
    name.textContent = item.name;
    const detail = document.createElement('span');
    detail.textContent = `Page ${item.page} · Row ${item.row}`;
    button.append(name, detail);
    button.addEventListener('click', () => openPattern(item));
    $('library-list').append(button);
  }
}

function save() {
  if (!current) return;
  clearTimeout(notesTimer);
  current.notes = $('notes').value;
  const { id, page, row, line, notes } = current;
  const savedRevision = ++revision;
  status('Saving progress…');
  drawLibrary();
  saveQueue = saveQueue.catch(() => {}).then(() => request(`/api/patterns/${id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ page, row, line, notes })
  })).then(() => { if (savedRevision === revision) status('Progress saved.'); }).catch(error => { showError(error); throw error; });
  // Keep the rejection handled even when no later save is queued.
  saveQueue.catch(() => {});
}

function updateControls() {
  $('page').textContent = `${current.page} / ${pdf.numPages}`;
  $('row').textContent = current.row;
  $('line').value = current.line;
  $('marker').style.top = `${current.line}%`;
  $('prev').disabled = current.page <= 1;
  $('next').disabled = current.page >= pdf.numPages;
  $('row-down').disabled = current.row === 0;
  $('row-up').disabled = false;
  $('line').disabled = false;
  $('page-wrap').style.pointerEvents = '';
}

async function render() {
  if (!pdf || !current) return;
  const version = ++renderVersion;
  const document = pdf;
  const pageNumber = current.page;
  if (renderTask) {
    renderTask.cancel();
    try { await renderTask.promise; } catch {}
  }
  const page = await document.getPage(pageNumber);
  if (version !== renderVersion || pdf !== document || current?.page !== pageNumber) return;
  const viewport = page.getViewport({ scale: 1 });
  const width = Math.max(1, Math.min($('page-wrap').clientWidth, 1000));
  const scale = width / viewport.width;
  const outputScale = Math.min(window.devicePixelRatio || 1, 2);
  const scaled = page.getViewport({ scale });
  const canvas = $('canvas');
  canvas.width = Math.floor(scaled.width * outputScale);
  canvas.height = Math.floor(scaled.height * outputScale);
  canvas.style.width = `${scaled.width}px`;
  canvas.style.height = `${scaled.height}px`;
  renderTask = page.render({ canvasContext: canvas.getContext('2d'), viewport: scaled, transform: [outputScale, 0, 0, outputScale, 0, 0] });
  try { await renderTask.promise; } catch (error) {
    if (error.name !== 'RenderingCancelledException') showError(error);
  }
}

async function openPattern(item) {
  if (current) save();
  const token = ++selection;
  current = item;
  pdf = null;
  for (const id of ['prev', 'next', 'row-down', 'row-up', 'line']) $(id).disabled = true;
  $('page-wrap').style.pointerEvents = 'none';
  $('canvas').width = 0;
  $('canvas').height = 0;
  $('empty').hidden = true;
  $('reader').hidden = false;
  $('title').textContent = item.name;
  $('notes').value = item.notes;
  drawLibrary();
  status('Loading pattern…');
  try {
    const loaded = await pdfjs.getDocument(`/api/patterns/${item.id}/file`).promise;
    if (token !== selection) { loaded.destroy(); return; }
    pdf = loaded;
    item.page = Math.min(item.page, pdf.numPages);
    updateControls();
    await render();
    status('');
  } catch (error) { if (token === selection) showError(error); }
}

$('upload').addEventListener('change', async event => {
  const file = event.target.files[0];
  if (!file) return;
  status('Importing pattern…');
  try {
    const name = file.name.replace(/\.pdf$/i, '').slice(0, 200);
    const item = await request(`/api/patterns?name=${encodeURIComponent(name)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: file
    });
    items.unshift(item);
    await openPattern(item);
  } catch (error) { showError(error); }
  event.target.value = '';
});

$('prev').onclick = () => { if (pdf && current.page > 1) { current.page--; updateControls(); save(); render(); } };
$('next').onclick = () => { if (pdf && current.page < pdf.numPages) { current.page++; updateControls(); save(); render(); } };
$('row-down').onclick = () => { if (current.row > 0) { current.row--; updateControls(); save(); } };
$('row-up').onclick = () => { current.row++; updateControls(); save(); };
$('line').oninput = event => { current.line = Number(event.target.value); updateControls(); save(); };
$('notes').oninput = () => { revision++; status('Saving progress…'); clearTimeout(notesTimer); notesTimer = setTimeout(save, 400); };
$('marker').addEventListener('pointerdown', event => {
  event.preventDefault();
  $('marker').setPointerCapture(event.pointerId);
});
$('marker').addEventListener('pointermove', event => {
  if (!$('marker').hasPointerCapture(event.pointerId)) return;
  const rect = $('page-wrap').getBoundingClientRect();
  current.line = Math.max(0, Math.min(100, (event.clientY - rect.top) / rect.height * 100));
  revision++;
  status('Saving progress…');
  updateControls();
});
$('marker').addEventListener('pointerup', save);
$('marker').addEventListener('pointercancel', save);
$('delete').onclick = async () => {
  if (!current || !confirm(`Remove "${current.name}" and its progress?`)) return;
  const id = current.id;
  clearTimeout(notesTimer);
  try {
    await saveQueue.catch(() => {});
    await request(`/api/patterns/${id}`, { method: 'DELETE' });
    items = items.filter(item => item.id !== id);
    if (current?.id === id) {
      selection++;
      current = null;
      pdf = null;
      $('reader').hidden = true;
      $('empty').hidden = false;
    }
    drawLibrary();
    status('Pattern removed.');
  } catch (error) { showError(error); }
};
let resizeTimer;
window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(render, 150); });
request('/api/patterns').then(result => { items = result; drawLibrary(); }).catch(showError);
