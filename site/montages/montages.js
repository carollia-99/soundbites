const byId = id => document.getElementById(id);
const fps = 24;
let catalog;
let auditioned;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function link(label, href, className) {
  const a = element('a', className, label);
  a.href = href;
  return a;
}

function stamp(seconds) {
  const whole = Math.floor(seconds);
  return [Math.floor(whole / 60), String(whole % 60).padStart(2, '0')].join(':');
}

function credit(line) {
  if (!line.speaker) return 'Speaker unverified';
  const direct = ['existing', 'L', 'S', 'P', 'A'].includes(line.basis);
  return direct ? line.speaker : 'Likely ' + line.speaker;
}

function sourceLink(line) {
  const a = link('Source ' + stamp(line.in) + ' ↗', 'https://www.youtube.com/watch?v=' + line.videoId + '&t=' + Math.floor(line.in) + 's', 'source');
  a.target = '_blank';
  a.rel = 'noopener';
  a.title = line.sourceTitle;
  a.setAttribute('aria-label', line.sourceTitle + ' at ' + stamp(line.in));
  return a;
}

function downloadLink(label, file, className = 'action') {
  const a = link(label, 'montages/' + file, className);
  a.download = file;
  return a;
}

function filmOption(film) {
  const a = link('', '#' + film.id, 'film-option');
  a.dataset.film = film.id;
  const image = element('img');
  image.src = 'montages/' + film.id + '.jpg';
  image.alt = '';
  const caption = element('span');
  caption.append(element('strong', '', film.title), element('small', '', stamp(Math.round(film.frames / fps))));
  a.append(image, caption);
  return a;
}

function showFilm(film) {
  const container = byId('cut');
  container.replaceChildren();
  const player = element('video', 'screen');
  player.controls = true;
  player.playsInline = true;
  player.preload = 'metadata';
  player.poster = 'montages/' + film.id + '.jpg';
  player.setAttribute('aria-label', film.title + ', montage video');
  const actions = element('div', 'film-actions');
  actions.append(downloadLink('Download MP4', film.id + '.mp4', 'action primary'), downloadLink('Download script', film.id + '.txt'), element('span', 'meta', (film.frames / fps).toFixed(1) + ' s · Captioned'));
  container.append(element('h2', '', film.title), element('p', 'description', film.description), player, actions, element('h3', '', 'Timed script'));
  previewSource(player, 'montages/' + film.id + '.mp4');
  for (const cue of film.cues) {
    const line = catalog.lines[cue.line];
    const row = element('div', 'script-row');
    const time = element('div');
    time.append(element('span', 'beat', cue.beat), element('span', 'tc', (cue.frame / fps).toFixed(1) + ' s'));
    const body = element('div');
    const seek = element('button', 'seek', line.text);
    seek.title = 'Play from this line';
    seek.onclick = () => {
      const play = () => {
        player.currentTime = cue.frame / fps;
        player.play().catch(() => player.focus());
      };
      if (player.readyState >= 1) play();
      else player.onloadedmetadata = play;
    };
    const meta = element('div', 'meta');
    if (!line.file) meta.append(element('span', 'mode', 'On-screen quote · '));
    meta.append(credit(line) + ' · ', sourceLink(line));
    body.append(seek, meta);
    row.append(time, body);
    container.append(row);
  }
  const end = element('div', 'meta', 'End card · 1 January 2027');
  container.append(end);
}

function playExcerpt() {
  const video = byId('excerpt');
  if (!auditioned || video.readyState < 1) return;
  video.currentTime = auditioned.start;
  video.play().catch(() => video.focus());
}

function audition(line) {
  const dialog = byId('audition');
  const video = byId('excerpt');
  auditioned = line;
  byId('audition-title').textContent = line.text;
  byId('excerpt-credit').replaceChildren(credit(line) + ' · ' + line.sourceTitle + ' · ', sourceLink(line));
  dialog.showModal();
  video.onloadedmetadata = playExcerpt;
  previewSource(video, line.file, () => dialog.open && auditioned === line);
}

function showLines() {
  const query = byId('search').value.trim().toLowerCase().replaceAll('’', "'");
  const theme = byId('theme').value;
  const media = byId('media').value;
  const matches = Object.entries(catalog.lines).filter(([, line]) => {
    const haystack = [line.text, line.speaker, line.sourceTitle].join(' ').toLowerCase().replaceAll('’', "'");
    return (!theme || line.theme === theme) && (!media || Boolean(line.file) === (media === 'clip')) && haystack.includes(query);
  });
  byId('count').textContent = matches.length + (matches.length === 1 ? ' voiceline' : ' voicelines');
  const list = byId('line-list');
  list.replaceChildren();
  if (!matches.length) list.append(element('p', '', 'No matching lines. Try another phrase or change the filters.'));
  for (const [id, line] of matches) {
    const row = element('article', 'line-row');
    const quote = element('div');
    quote.append(element('blockquote', '', line.text));
    const details = element('details');
    details.append(element('summary', '', line.sourceTitle));
    const evidence = {L:'Name printed in transcript', S:'Self-introduction', P:'Named publisher transcript match', A:'Timed credited transcript match', existing:'Existing excerpt or transcript label'};
    details.append(element('p', '', (evidence[line.basis] || (line.speaker ? 'Inferred from interview context' : 'No speaker label for this passage')) + '. Source interval ' + line.in.toFixed(2) + '–' + line.out.toFixed(2) + ' s.'));
    const uses = catalog.cuts.filter(film => film.cues.some(cue => cue.line === id));
    if (uses.length) {
      const used = element('div', 'uses', 'In ');
      for (const film of uses) used.append(link(film.title, '#' + film.id));
      details.append(used);
    }
    quote.append(details);
    const who = element('div');
    who.append(element('strong', '', credit(line)), element('div', 'meta', line.theme + ' · ' + (line.out - line.in).toFixed(1) + ' s'));
    const actions = element('div', 'actions');
    if (line.file) {
      const play = element('button', '', 'Play line');
      play.onclick = () => audition(line);
      actions.append(play);
    } else {
      actions.append(element('span', 'meta', 'Transcript only'));
    }
    actions.append(sourceLink(line));
    row.append(quote, who, actions);
    list.append(row);
  }
}

function route() {
  const key = location.hash.slice(1);
  const library = key === 'voicelines';
  byId('films').hidden = library;
  byId('voicelines').hidden = !library;
  const film = catalog.cuts.find(f => f.id === key) || catalog.cuts[0];
  for (const [id, active] of [['films-tab', !library], ['lines-tab', library]]) {
    if (active) byId(id).setAttribute('aria-current', 'page');
    else byId(id).removeAttribute('aria-current');
  }
  if (library) {
    byId('cut').querySelector('video')?.pause();
    showLines();
  } else {
    for (const a of byId('film-list').children) {
      if (a.dataset.film === film.id) a.setAttribute('aria-current', 'true');
      else a.removeAttribute('aria-current');
    }
    showFilm(film);
  }
}

async function start() {
  const response = await fetch('montages/catalog.json');
  if (!response.ok) throw Error('Could not load montage library');
  catalog = await response.json();
  byId('film-list').append(...catalog.cuts.map(filmOption));
  byId('films-tab').textContent += ' (' + catalog.cuts.length + ')';
  byId('lines-tab').textContent += ' (' + Object.keys(catalog.lines).length + ')';
  for (const theme of [...new Set(Object.values(catalog.lines).map(line => line.theme))].sort()) byId('theme').add(new Option(theme, theme));
  byId('search').oninput = showLines;
  byId('theme').onchange = byId('media').onchange = showLines;
  byId('audition').onclose = () => {
    const video = byId('excerpt');
    video.pause();
    video.onloadedmetadata = null;
    video.removeAttribute('src');
    video.load();
    auditioned = null;
  };
  const excerpt = byId('excerpt');
  excerpt.onplaying = () => {
    function checkEnd() {
      if (!auditioned || excerpt.paused) return;
      if (excerpt.currentTime >= auditioned.end) {
        excerpt.pause();
        excerpt.currentTime = auditioned.end;
      } else {
        requestAnimationFrame(checkEnd);
      }
    }
    checkEnd();
  };
  byId('replay').onclick = playExcerpt;
  window.addEventListener('hashchange', route);
  byId('status').hidden = true;
  route();
}
start().catch(() => {
  byId('status').hidden = false;
  byId('status').textContent = 'Could not load the montage library. Reload to try again.';
});
