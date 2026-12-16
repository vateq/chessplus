chrome.storage.sync.get(SP_DEFAULTS).then(s => {
  const draw = () => {
    for (const i of document.querySelectorAll('input')) i.checked = s[i.name];
    document.querySelector('select').value = s.quality;
  };
  const save = (k, v) => { s[k] = v; chrome.storage.sync.set({ [k]: v }); draw(); };
  document.querySelectorAll('input').forEach(i => { i.onchange = () => save(i.name, i.checked); });
  document.querySelector('select').onchange = e => save('quality', e.target.value);
  draw();
});
