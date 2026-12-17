// The Projects sheet.
import { app, upgrade } from './app.js';
import { list, openProject, newProject, rename, duplicate, remove, backup, restoreBackup } from './save.js';
import { $ } from './ui.js';
import { share } from './share.js';

const sheet = $('#projects'), box = $('#plist'), note = $('#pnote');
let open = null, sure = null; // id of the project whose options show, and of the one about to be deleted

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const when = t => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// One job at a time, in order; failures are shown in the sheet.
let line = Promise.resolve();
function job(fn, failed) {
  return line = line.then(async () => {
    sheet.classList.add('busy');
    try { await fn(); }
    catch (e) { note.textContent = e.message === 'unsaved' ? "This beat couldn't be saved, so it stays open. Free some space: delete a project here, or make a backup first." : failed; }
    finally { sheet.classList.remove('busy'); }
  });
}

async function draw() {
  const items = await list();
  box.replaceChildren(...items.map(p => {
    const here = p.id === app.project.id, n = upgrade(p.project).loops.filter(l => l.events.length).length;
    const main = el('button', { className: 'pmain' },
      el('span', { className: 'pname', textContent: p.name }),
      el('span', { className: 'pinfo', textContent: `${here ? 'Open now' : when(p.updated)}, ${p.project.bpm} BPM, ${n ? n + (n === 1 ? ' loop' : ' loops') : 'empty'}` }));
    main.onclick = () => job(async () => { await openProject(p.id); close(); app.say('Opened ' + p.name); }, "Couldn't open that project.");
    const more = el('button', { className: 'pmore', textContent: open === p.id ? 'Done' : 'Edit' });
    more.setAttribute('aria-label', `${more.textContent} ${p.name}`);
    more.onclick = () => { open = open === p.id ? null : p.id; sure = null; job(draw); };
    const row = el('div', { className: 'prow' + (here ? ' here' : '') }, main, more);
    if (open !== p.id) return row;
    const name = el('input', { value: p.name, maxLength: 40, enterKeyHint: 'done', autocomplete: 'off', spellcheck: false });
    name.setAttribute('aria-label', 'Project name');
    name.onkeydown = e => { if (e.key === 'Enter') name.blur(); };
    name.onchange = () => job(async () => { await rename(p.id, name.value); await draw(); }, "Couldn't rename it.");
    name.onblur = () => scrollTo(0, 0); // iOS can leave the page shifted after the keyboard closes
    const copy = el('button', { className: 'key', textContent: 'Duplicate' });
    copy.onclick = () => job(async () => { await duplicate(p.id); open = null; await draw(); note.textContent = 'Copy made.'; }, "Couldn't make a copy. Storage may be full.");
    const del = el('button', { className: 'key danger', textContent: sure === p.id ? 'Delete for good' : 'Delete' });
    del.onclick = () => {
      if (sure !== p.id) { sure = p.id; del.textContent = 'Delete for good'; note.textContent = `${p.name} can't be brought back after this.`; return; }
      job(async () => { await remove(p.id); open = sure = null; await draw(); note.textContent = 'Deleted.'; }, "Couldn't delete it.");
    };
    row.append(name, copy, del);
    return row;
  }));
}
const LAST = 'beat-sketch-backup';
function about() {
  let t = 0;
  try { t = +localStorage.getItem(LAST); } catch {}
  return 'Every project saves itself as you play. ' + (t ? `Last backup: ${new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' })}.` : 'No backup yet: if you delete the app, they go with it.');
}
function close() { sheet.hidden = true; $('#app').inert = false; open = sure = null; document.activeElement?.blur(); app.changed(false); }

$('#library').addEventListener('click', () => { note.textContent = about(); sheet.hidden = false; $('#app').inert = true; $('#pclose').focus({ preventScroll: true }); job(draw, "Couldn't read your projects."); });
$('#pclose').addEventListener('click', close);
sheet.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
sheet.addEventListener('click', e => { if (e.target === sheet) close(); });
$('#pnew').addEventListener('click', () => job(async () => { await newProject(); close(); app.say(app.project.name + ' started'); }, "Couldn't start a project."));
$('#pbackup').addEventListener('click', () => job(async () => {
  const { file, count } = await backup();
  close();
  share([file], `${count} project${count === 1 ? '' : 's'}, ${(file.size / 1e6).toFixed(1)} MB. Save it to Files to keep it safe.`, null, () => { try { localStorage.setItem(LAST, Date.now()); } catch {} });
}, "Couldn't make the backup."));
$('#prestore').addEventListener('click', () => $('#bfile').click());
$('#bfile').addEventListener('change', e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) job(async () => {
    const n = await restoreBackup(f);
    await draw(); note.textContent = n ? `${n} project${n === 1 ? '' : 's'} brought back.` : 'Everything in that backup is already here.';
  }, "That isn't a Beat Sketch backup, or it's damaged.");
});
app.listeners.push(() => { $('#library .val').textContent = app.project?.name ?? ''; });
