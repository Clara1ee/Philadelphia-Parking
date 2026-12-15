'use strict';
/* Scan a sign: read a photo of parking signs with Claude and say whether you can park now. */

let scanCtx = null;
function viewScan() {
  scanCtx = appState.sel ? { ...appState.sel } : null;
  openView(
    `<div class="intro"><h2>${icon('scan')} Scan a sign</h2><p>Take a photo of the whole sign stack. Claude reads it and tells you, in plain words, whether you can park here right now and until when.</p></div>
  <div class="zone" style="margin-bottom:8px">${scanCtx ? 'For ' + escapeHtml(curbTitle(scanCtx.s, scanCtx.side)) : 'Tip: tap the curb on the map first, so the answer also uses city data and can be shared there.'}</div>
  <label class="file pri" for="sfile">Take or choose a photo</label><input type="file" id="sfile" accept="image/*" capture="environment" hidden>
  <div id="scanout"></div>
  ${infoBox('How it works', 'The photo goes to Claude to be read and isn’t stored. Always check the answer against the sign.')}`,
    true,
  );
  appState.sel = null;
  navOn('nav-scan');
  $('sfile').onchange = event => {
    const file = event.target.files && event.target.files[0];
    if (file) scan(file);
  };
}
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight)),
      canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  } finally {
    URL.revokeObjectURL(url);
  }
}
async function scan(file) {
  const out = $('scanout'),
    say = (heading, body) => (out.innerHTML = infoBox(heading, body));
  say('Reading the sign…', 'This takes a few seconds.');
  const sample = await capability('sample');
  if (!sample)
    return say('Sign reading isn’t available here', 'It needs you signed in to Claude in a browser or the Claude app.');
  let lim = {};
  try {
    lim = await sample.limits();
  } catch {
    // Older hosts lack limits(); treat that as no image support, which the next line reports.
  }
  if (!lim.images) return say('Photo reading isn’t available in this view', 'Try the Claude app or claude.ai in a browser.');
  let blob;
  try {
    blob = await shrink(file);
  } catch (error) {
    return say('Couldn’t open that photo', 'Try a JPEG or PNG.');
  }
  const clock = cityClock(new Date()),
    context = scanCtx;
  const known = context
    ? runs(context, new Date(Math.floor(Date.now() / 9e5) * 9e5), 24)
        .slice(0, 4)
        .map(run => `${shortWhen(new Date(run.start), new Date())}: ${run.label}`)
        .join('; ')
    : '';
  const prompt = `You read street parking signs in ${CITY.name}. The photo shows a parking sign stack. Right now it is ${DAY_NAMES_FULL[clock.wd]} ${clock.mo}/${clock.d}/${clock.y}, ${clockText(clock.h, clock.mi)} local time.${context ? ` The driver is at ${curbTitle(context.s, context.side)}. City data for this curb says: ${known}.` : ''}
Read every sign exactly. Decide if a regular passenger car without permits may park right now, and until when. Do not guess text you cannot read. If the photo is not a parking sign or is unreadable, say so.
Reply with JSON only: {"readable":true|false,"verdict":"yes"|"no"|"limited"|"unclear","headline":"under 60 characters, e.g. Yes, 2-hour limit until 6 PM","detail":"one or two plain sentences","until":"time text or null","signs":["each sign transcribed in plain words"],"confidence":"high"|"medium"|"low"}`;
  let reply;
  try {
    reply = await sample.json(prompt, { images: [blob], modelTier: 'default' });
  } catch (error) {
    return error && error.code === 'rate_limited'
      ? say('Too many scans right now', 'Wait a minute and try again.')
      : say('Couldn’t read the sign', 'Try again with a closer, sharper photo.');
  }
  if (!reply || reply.readable === false)
    return say('Couldn’t read a parking sign', 'Get closer so the whole sign stack fills the photo, and avoid glare.');
  const kind = { yes: 'g', no: 'x', limited: 'm' }[reply.verdict] || 'u',
    signs = Array.isArray(reply.signs) ? reply.signs.map(String).slice(0, 8) : [];
  out.innerHTML = `<div class="big ${kind}"><b>${escapeHtml(reply.headline || 'Read the details below')}</b><small>${escapeHtml(reply.detail || '')}</small></div>
  <p class="conf">Claude’s read, confidence ${escapeHtml(reply.confidence || 'unknown')}. Double-check it against the sign.</p>
  ${signs.length ? `<h4>What the signs say</h4><ul class="rules">${signs.map(x => `<li><i style="background:var(--ink)"></i><span>${escapeHtml(x)}</span></li>`).join('')}</ul>` : ''}
  ${context && signs.length ? '<div class="acts"><button type="button" class="pri" id="ssave">Share these signs on the map</button></div>' : ''}`;
  if ($('ssave'))
    $('ssave').onclick = async () => {
      try {
        await saveReport('Sign reading from a photo', signs.join(' · ').slice(0, 280), null, context.lng, context.lat);
        $('ssave').disabled = true;
        $('ssave').textContent = 'Shared on the map';
      } catch (error) {
        toast('Couldn’t share it right now.');
      }
    };
}

/* =================== Find a spot =================== */
