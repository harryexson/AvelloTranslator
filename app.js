const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const languages = [
  { id: 'en', name: 'English', native: 'English', voice: 'en-US' },
  { id: 'es', name: 'Spanish', native: 'Español', voice: 'es-ES' },
  { id: 'fr', name: 'French', native: 'Français', voice: 'fr-FR' },
  { id: 'it', name: 'Italian', native: 'Italiano', voice: 'it-IT' },
  { id: 'ja', name: 'Japanese', native: '日本語', voice: 'ja-JP' },
];
const phrases = {
  repeat: { en: 'Could you repeat that?', es: '¿Puedes repetirlo?', fr: 'Peux-tu répéter ?', it: 'Puoi ripetere?', ja: 'もう一度言ってもらえますか？' },
  slow: { en: 'A little slower, please.', es: 'Más despacio, por favor.', fr: 'Un peu plus lentement, s’il te plaît.', it: 'Un po’ più lentamente, per favore.', ja: 'もう少しゆっくりお願いします。' },
  understand: { en: 'I didn’t quite understand.', es: 'No entendí bien.', fr: 'Je n’ai pas bien compris.', it: 'Non ho capito bene.', ja: 'よく分かりませんでした。' },
  thanks: { en: 'Thank you for your help.', es: 'Gracias por tu ayuda.', fr: 'Merci pour ton aide.', it: 'Grazie per il tuo aiuto.', ja: '助けてくれてありがとう。' },
  cafe: { en: 'Hi, can you recommend a place nearby?', es: 'Hola, ¿me recomiendas algún lugar por aquí?', fr: 'Bonjour, peux-tu me recommander un endroit près d’ici ?', it: 'Ciao, mi consigli un posto qui vicino?', ja: 'こんにちは。この近くでおすすめの場所はありますか？' },
  reply: { en: 'There’s a lovely café just around the corner.', es: 'Hay una cafetería encantadora a la vuelta.', fr: 'Il y a un joli café juste au coin de la rue.', it: 'C’è un bel caffè proprio dietro l’angolo.', ja: '角を曲がったところに素敵なカフェがあります。' },
  directions: { en: 'Is it easy to walk there?', es: '¿Es fácil llegar caminando?', fr: 'Est-ce facile d’y aller à pied ?', it: 'È facile arrivarci a piedi?', ja: '歩いて簡単に行けますか？' },
  nearby: { en: 'Yes, it’s only a five-minute walk.', es: 'Sí, está a solo cinco minutos caminando.', fr: 'Oui, c’est à seulement cinq minutes à pied.', it: 'Sì, sono solo cinque minuti a piedi.', ja: 'はい、歩いてわずか5分です。' },
  travel: { en: 'Which train goes to the city center?', es: '¿Qué tren va al centro de la ciudad?', fr: 'Quel train va au centre-ville ?', it: 'Quale treno va in centro?', ja: '市内中心部へ行く電車はどれですか？' },
  travelReply: { en: 'Take the next train from platform two.', es: 'Toma el próximo tren desde el andén dos.', fr: 'Prends le prochain train sur le quai deux.', it: 'Prendi il prossimo treno dal binario due.', ja: '2番ホームから次の電車に乗ってください。' },
  work: { en: 'It’s lovely to meet you. What are you working on?', es: 'Encantado de conocerte. ¿En qué estás trabajando?', fr: 'Ravi de te rencontrer. Sur quoi travailles-tu ?', it: 'Piacere di conoscerti. A cosa stai lavorando?', ja: 'お会いできてうれしいです。どんな仕事をしていますか？' },
  workReply: { en: 'We’re designing a new community space.', es: 'Estamos diseñando un nuevo espacio comunitario.', fr: 'Nous concevons un nouvel espace communautaire.', it: 'Stiamo progettando un nuovo spazio per la comunità.', ja: '新しいコミュニティスペースを設計しています。' },
};
let source = 'en', target = 'es', context = 'Everyday', activeScreen = 'home';
let selectedSide = 'source', sampleIndex = { source: 0, target: 0 };
let sessionId = Date.now(), entries = [], viewingEntries = null, playbackToken = 0, busy = false;
let toastTimer, voiceTimer;
const getLanguage = (id) => languages.find((language) => language.id === id);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function toast(message) {
  clearTimeout(toastTimer); $('#toast').textContent = message; $('#toast').classList.add('visible');
  toastTimer = setTimeout(() => $('#toast').classList.remove('visible'), 4500);
}
function showScreen(screen, scroll = false) {
  activeScreen = screen;
  $$('[data-preview]').forEach((column) => column.classList.toggle('mobile-active', column.dataset.preview === screen));
  $$('[data-screen]').forEach((button) => { const active = button.dataset.screen === screen; button.classList.toggle('selected', active); button.setAttribute('aria-pressed', active); });
  if (scroll) {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const element = matchMedia('(max-width:850px)').matches ? $('.mobile-screen-tabs') : $(`[data-preview="${screen}"]`);
    element.scrollIntoView({ block: 'center', behavior: reduced ? 'instant' : 'smooth' });
  }
}
function openDialog(id) { const dialog = $(`#${id}`); if (!dialog.open) dialog.showModal(); }
function clearPlayback() {
  playbackToken++; clearTimeout(voiceTimer); if ('speechSynthesis' in window) speechSynthesis.cancel();
  busy = false; $('.conversation-phone').classList.remove('speaking');
  $$('.active-speaking').forEach((panel) => panel.classList.remove('active-speaking'));
  $$('.playing').forEach((card) => card.classList.remove('playing'));
  $('#speak-hint').textContent = 'Tap a microphone to try a sample exchange';
  $$('[data-speak]').forEach((button) => button.removeAttribute('aria-busy'));
}
function speak(text, language, { slow = false, onFinish } = {}) {
  if (!('speechSynthesis' in window)) { toast('Voice playback is unavailable in this browser. The translation is shown on screen.'); onFinish?.(); return; }
  const voice = speechSynthesis.getVoices().find((item) => item.lang.replace('_', '-').toLowerCase().startsWith(language));
  if (!voice) { toast(`A ${getLanguage(language).name} voice isn’t available on this device. The translation is shown on screen.`); onFinish?.(); return; }
  speechSynthesis.cancel(); clearTimeout(voiceTimer);
  const utterance = new SpeechSynthesisUtterance(text); utterance.lang = getLanguage(language).voice; utterance.voice = voice;
  utterance.rate = slow ? 0.75 : Number($('#pace').value);
  let ended = false;
  const finish = () => { if (ended) return; ended = true; clearTimeout(voiceTimer); onFinish?.(); };
  utterance.onend = finish;
  utterance.onerror = (event) => { if (event.error !== 'canceled' && event.error !== 'interrupted') toast('Voice playback could not start. Try Hear again.'); finish(); };
  voiceTimer = setTimeout(finish, 18000);
  speechSynthesis.speak(utterance);
}
function createEntry(key, side) {
  return { key, side, source: side === 'source' ? source : target, target: side === 'source' ? target : source, timestamp: new Date().toISOString() };
}
function updatePanel(key, side) {
  if (side === 'source') {
    $('#target-transcript').textContent = phrases[key][target]; $('#target-transcript').lang = target;
    $('#source-original').textContent = phrases[key][source]; $('#source-original').lang = source;
  } else {
    $('#source-transcript').textContent = phrases[key][source]; $('#source-transcript').lang = source;
    $('#target-original').textContent = phrases[key][target]; $('#target-original').lang = target;
  }
}
function seedSession() {
  const keys = context === 'Travel' ? ['travel', 'travelReply'] : context === 'Work' ? ['work', 'workReply'] : ['cafe', 'reply'];
  entries = [createEntry(keys[0], 'source'), createEntry(keys[1], 'target')];
  updatePanel(keys[0], 'source'); updatePanel(keys[1], 'target'); sampleIndex = { source: 0, target: 0 };
}
function updateLanguages() {
  $$('.source-name').forEach((element) => element.textContent = getLanguage(source).name);
  $$('.target-name').forEach((element) => element.textContent = getLanguage(target).name);
  $$('.source-initial,.source-code').forEach((element) => element.textContent = source.toUpperCase());
  $$('.target-initial,.target-code').forEach((element) => element.textContent = target.toUpperCase());
  $$('[data-phrase-text]').forEach((element) => { element.textContent = phrases[element.dataset.phraseText][target]; element.lang = target; });
  $$('[data-phrase]').forEach((button) => {
    const key = button.dataset.phrase;
    button.querySelector('strong').textContent = phrases[key][source]; button.querySelector('strong').lang = source;
    button.setAttribute('aria-label', `Say “${phrases[key][source]}” in ${getLanguage(target).name}`);
  });
  $('#play-target').setAttribute('aria-label', `Hear the ${getLanguage(target).name} translation`);
  $('#play-source').setAttribute('aria-label', `Hear the ${getLanguage(source).name} translation`);
  $$('[data-speak]').forEach((button) => button.setAttribute('aria-label', `Play sample ${button.dataset.speak === 'source' ? 'message' : 'reply'} in ${getLanguage(button.dataset.speak === 'source' ? source : target).name}`));
  const lastSource = [...entries].reverse().find((entry) => entry.side === 'source');
  const lastTarget = [...entries].reverse().find((entry) => entry.side === 'target');
  updatePanel(lastSource?.key || 'cafe', 'source'); updatePanel(lastTarget?.key || 'reply', 'target');
}
async function playSample(side, requestedKey) {
  if (busy) return;
  clearPlayback(); busy = true; const token = playbackToken;
  const samples = side === 'source' ? [context === 'Travel' ? 'travel' : context === 'Work' ? 'work' : 'directions', 'thanks', 'cafe'] : [context === 'Travel' ? 'travelReply' : context === 'Work' ? 'workReply' : 'nearby', 'reply', 'thanks'];
  const key = requestedKey || samples[sampleIndex[side]++ % samples.length];
  const outputLanguage = side === 'source' ? target : source;
  const outputPanel = side === 'source' ? $('.their-panel') : $('.your-panel');
  $('.conversation-phone').classList.add('speaking'); outputPanel.classList.add('active-speaking');
  $$('[data-speak]').forEach((button) => button.setAttribute('aria-busy', 'true'));
  $('#speak-hint').textContent = 'Preparing sample translation…';
  await sleep(matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 500);
  if (token !== playbackToken) return;
  const entry = createEntry(key, side); entries.push(entry); updatePanel(key, side);
  const finish = () => { if (token === playbackToken) clearPlayback(); };
  if ($('#autoplay').checked) { $('#speak-hint').textContent = `Playing in ${getLanguage(outputLanguage).name}…`; speak(phrases[key][outputLanguage], outputLanguage, { slow: key === 'slow', onFinish: finish }); }
  else { finish(); toast('Sample translation ready. Tap Hear again to listen.'); }
}
function showLanguageOptions() {
  const query = $('#language-search').value.toLowerCase().trim();
  const current = selectedSide === 'source' ? source : target;
  const other = selectedSide === 'source' ? target : source;
  const list = $('#language-options'); list.replaceChildren();
  languages.filter((language) => `${language.name} ${language.native}`.toLowerCase().includes(query)).forEach((language) => {
    const button = document.createElement('button'); button.className = `language-option${language.id === current ? ' selected' : ''}`;
    button.innerHTML = `<span class="language-initial">${language.id.toUpperCase()}</span><span>${language.name}<small>${language.native}</small></span>${language.id === current ? '<svg class="icon"><use href="#i-check"/></svg>' : ''}`;
    button.setAttribute('aria-pressed', language.id === current);
    button.addEventListener('click', () => {
      clearPlayback();
      if (language.id === other) { [source, target] = [target, source]; }
      else if (selectedSide === 'source') source = language.id; else target = language.id;
      // A language change begins a new demo session so older messages retain their actual language pair.
      sessionId = Date.now(); seedSession(); updateLanguages(); $('#language-dialog').close();
      toast(`${getLanguage(source).name} ↔ ${getLanguage(target).name}. New demo session started.`);
    }); list.append(button);
  });
  if (!list.children.length) { const empty = document.createElement('p'); empty.className = 'muted'; empty.textContent = 'No matching demo language. Try English, Spanish, French, Italian, or Japanese.'; list.append(empty); }
}
function renderTranscript(items = entries) {
  const list = $('#transcript-list'); list.replaceChildren();
  items.forEach((entry) => {
    const card = document.createElement('div'); card.className = `transcript-entry ${entry.side}`;
    const label = document.createElement('small'); label.textContent = `${getLanguage(entry.source).name} → ${getLanguage(entry.target).name}`;
    const translated = document.createElement('p'); translated.textContent = phrases[entry.key][entry.target]; translated.lang = entry.target;
    const original = document.createElement('span'); original.textContent = phrases[entry.key][entry.source]; original.lang = entry.source;
    card.append(label, translated, original); list.append(card);
  });
}
function openTranscript() { viewingEntries = null; renderTranscript(); $('#save-session').hidden = false; openDialog('transcript-dialog'); }
function getSaved() { try { const saved = JSON.parse(localStorage.getItem('avello-saved') || '[]'); return Array.isArray(saved) ? saved.filter((item) => item && Array.isArray(item.entries) && item.entries.length && item.entries.every((entry) => entry && phrases[entry.key] && getLanguage(entry.source) && getLanguage(entry.target))) : []; } catch { return []; } }
function showSaved() {
  $('#home-view').hidden = true; $('#saved-view').hidden = false;
  $$('.app-nav button').forEach((button) => button.classList.toggle('selected', button.id === 'saved-nav'));
  const list = $('#saved-list'); list.replaceChildren(); const saved = getSaved();
  if (!saved.length) {
    list.innerHTML = '<div class="empty-saved"><svg class="icon"><use href="#i-heart"/></svg><p>A good conversation is worth keeping.<br>Save your demo session from the transcript.</p><button id="empty-open-transcript">Open this transcript</button></div>';
    $('#empty-open-transcript').addEventListener('click', openTranscript);
  }
  saved.forEach((item) => {
    const button = document.createElement('button'); button.className = 'saved-item';
    const title = document.createElement('strong'); title.textContent = `${getLanguage(item.entries[0].source).name} ↔ ${getLanguage(item.entries[0].target).name}`;
    const detail = document.createElement('span'); detail.textContent = `${item.entries.length} messages · ${new Date(item.savedAt).toLocaleDateString()}`;
    button.append(title, detail); button.addEventListener('click', () => { viewingEntries = item.entries; renderTranscript(viewingEntries); $('#save-session').hidden = true; openDialog('transcript-dialog'); }); list.append(button);
  }); showScreen('home', true);
}
function showHome() { $('#home-view').hidden = false; $('#saved-view').hidden = true; $$('.app-nav button').forEach((button) => button.classList.toggle('selected', button.id === 'home-nav')); showScreen('home'); }
$$('[data-platform]').forEach((button) => button.addEventListener('click', () => {
  document.body.classList.toggle('android', button.dataset.platform === 'android');
  $$('[data-platform]').forEach((item) => { const selected = item === button; item.classList.toggle('selected', selected); item.setAttribute('aria-pressed', selected); });
}));
$$('[data-screen]').forEach((button) => button.addEventListener('click', () => showScreen(button.dataset.screen)));
$$('[data-language]').forEach((button) => button.addEventListener('click', () => { selectedSide = button.dataset.language; $('#language-title').textContent = selectedSide === 'source' ? 'I speak' : 'They speak'; $('#language-search').value = ''; showLanguageOptions(); openDialog('language-dialog'); }));
$('#language-search').addEventListener('input', showLanguageOptions);
$('.swap-languages').addEventListener('click', () => { clearPlayback(); [source, target] = [target, source]; sessionId = Date.now(); seedSession(); updateLanguages(); toast('Languages swapped. New demo session started.'); });
$$('.settings-button').forEach((button) => button.addEventListener('click', () => openDialog('settings-dialog')));
$$('.start-conversation').forEach((button) => button.addEventListener('click', () => { clearPlayback(); showScreen('conversation', true); toast(`Ready for your ${context.toLowerCase()} conversation. Tap a microphone to hear a sample.`); }));
$$('[data-context]').forEach((button) => button.addEventListener('click', () => { clearPlayback(); context = button.dataset.context; sessionId = Date.now(); seedSession(); $$('[data-context]').forEach((item) => item.classList.toggle('selected', item === button)); toast(`${context} sample conversation selected.`); }));
$$('[data-speak]').forEach((button) => button.addEventListener('click', () => playSample(button.dataset.speak)));
$('#play-target').addEventListener('click', () => { clearPlayback(); speak($('#target-transcript').textContent, target); });
$('#play-source').addEventListener('click', () => { clearPlayback(); speak($('#source-transcript').textContent, source); });
$('#flip-view').addEventListener('click', () => { const flipped = $('#their-panel').classList.toggle('flipped'); $('#flip-view').setAttribute('aria-pressed', flipped); toast(flipped ? 'Their side now faces the person across from you.' : 'Both sides now face you.'); });
$('#open-tools').addEventListener('click', () => showScreen('tools', true));
$('#tools-back').addEventListener('click', () => showScreen('conversation', true));
$('#open-transcript').addEventListener('click', openTranscript);
$('#end-session').addEventListener('click', openTranscript);
$('#history-nav').addEventListener('click', openTranscript);
$('#home-nav').addEventListener('click', showHome);
$('#saved-nav').addEventListener('click', showSaved);
$('#close-saved').addEventListener('click', showHome);
$('#phrase-info').addEventListener('click', () => toast('Tap a prepared phrase to play it in the other person’s language.'));
$$('[data-phrase]').forEach((button) => button.addEventListener('click', async () => {
  const key = button.dataset.phrase;
  if (busy) return;
  button.classList.add('playing');
  await playSample('source', key);
  if (busy) button.classList.add('playing');
}));
$('#custom-phrase').addEventListener('click', () => {
  $('#custom-input').value = ''; $('#custom-feedback').textContent = 'Live translation will be connected in the production app.';
  const suggestions = $('#sample-suggestions'); suggestions.replaceChildren();
  ['repeat', 'slow', 'thanks'].forEach((key) => { const button = document.createElement('button'); button.textContent = phrases[key][source]; button.addEventListener('click', () => $('#custom-input').value = phrases[key][source]); suggestions.append(button); });
  openDialog('custom-dialog');
});
$('#say-custom').addEventListener('click', () => {
  const text = $('#custom-input').value.trim().toLowerCase().replace(/[.!?。？]+$/g, '');
  const key = Object.keys(phrases).find((key) => phrases[key][source].toLowerCase().replace(/[.!?。？]+$/g, '') === text);
  if (!key) { $('#custom-feedback').textContent = 'Choose one of the sample phrases above. Free-form translation needs the production translation service.'; return; }
  if (busy) { $('#custom-feedback').textContent = 'Wait for the current sample to finish, then try again.'; return; }
  $('#custom-dialog').close(); playSample('source', key);
});
$('#download-transcript').addEventListener('click', () => {
  const items = viewingEntries || entries;
  const body = `SPEAKIRA — DEMO TRANSCRIPT\nPrepared sample translations, not a live recording.\n\n${items.map((entry) => `${getLanguage(entry.source).name}: ${phrases[entry.key][entry.source]}\n${getLanguage(entry.target).name}: ${phrases[entry.key][entry.target]}`).join('\n\n')}`;
  const url = URL.createObjectURL(new Blob([body], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a'); link.href = url; link.download = 'avello-demo-transcript.txt'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); toast('Demo transcript downloaded.');
});
$('#save-session').addEventListener('click', () => {
  try { const saved = getSaved().filter((item) => item.id !== sessionId); saved.unshift({ id: sessionId, savedAt: new Date().toISOString(), entries: [...entries] }); localStorage.setItem('avello-saved', JSON.stringify(saved.slice(0, 20))); toast('Conversation saved on this device.'); if (!$('#saved-view').hidden) showSaved(); }
  catch { toast('This browser could not save the conversation. Download the transcript instead.'); }
});
$('#reset-demo').addEventListener('click', () => {
  clearPlayback(); source = 'en'; target = 'es'; context = 'Everyday'; sessionId = Date.now(); seedSession(); updateLanguages();
  $('#their-panel').classList.remove('flipped'); $('#flip-view').setAttribute('aria-pressed', 'false'); $('#autoplay').checked = true; $('#pace').value = '1';
  $$('[data-context]').forEach((button) => button.classList.toggle('selected', button.dataset.context === context));
  showHome(); toast('Demo reset. Saved conversations are still on this device.');
});
$$('dialog').forEach((dialog) => dialog.addEventListener('click', (event) => { if (event.target === dialog) { const box = dialog.getBoundingClientRect(); if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close(); } }));
$$('.site-nav a').forEach((link) => link.addEventListener('click', () => { $$('.site-nav a').forEach((item) => item.classList.toggle('active', item === link)); }));
window.addEventListener('pagehide', clearPlayback);
seedSession(); updateLanguages(); showScreen(activeScreen);
if ('speechSynthesis' in window) speechSynthesis.getVoices();
