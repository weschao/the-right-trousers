// render the Veo clicker's picture at given video times and a given view, in a real headless Chrome over CDP,
// and save each canvas as a PNG. used 2026-11-22 to check the two-lens seam (old vs new served on two ports).
//
// 1. serve web/ on a spare port:  PORT=4188 node scripts/serve.mjs
// 2. start Chrome:  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new
//      --remote-debugging-port=9333 --user-data-dir=<scratch dir> --autoplay-policy=no-user-gesture-required
// 3. node sanity/veo-render.mjs <page port> <session.json> <out prefix> <seconds,seconds,...> <yaw°> <pitch°> <field of view°> [flat|wide]
//
// session.json is a game's veoSession from a library export; its video streams from Veo's CDN without a login.
// yaw 0 is straight ahead of the rig, where the two lenses meet; pitch is positive looking down
import fs from 'node:fs';
const [pagePort, sessionPath, outPrefix, timesText, yawDegrees, pitchDegrees, fieldOfViewDegrees, projection = 'flat'] = process.argv.slice(2);
const session = JSON.parse(fs.readFileSync(sessionPath));
const target = await (await fetch('http://127.0.0.1:9333/json/new?about:blank', {method: 'PUT'})).json();
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise(resolve => socket.addEventListener('open', resolve, {once: true}));
let nextId = 1;
const pending = new Map();
socket.addEventListener('message', event => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) { pending.get(message.id)(message); pending.delete(message.id); }
});
const send = (method, params = {}) => new Promise(resolve => { const id = nextId++; pending.set(id, resolve); socket.send(JSON.stringify({id, method, params})); });
async function evaluate(expression) {
  const reply = await send('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true});
  if (reply.result?.exceptionDetails) throw Error(JSON.stringify(reply.result.exceptionDetails).slice(0, 500));
  return reply.result?.result?.value;
}
const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
async function until(expression, label, timeout = 120000) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (await evaluate(expression)) return; await pause(250); }
  throw Error(`timed out: ${label}`);
}
await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', {width: 1400, height: 900, deviceScaleFactor: 1, mobile: false});
// a hidden tab suspends the video element: make this one count as foreground
await send('Page.setWebLifecycleState', {state: 'active'});
await send('Page.navigate', {url: `http://localhost:${pagePort}/veo_field_clicker.html`});
await until('!!window.ACTIONS && ACTIONS.probe().viewFitted', 'page');
const times = timesText.split(',').map(Number);
await evaluate(`ACTIONS.importSession(${JSON.stringify({...session, video_time: times[0], view: null})})`);
for (const seconds of times) {
  await evaluate(`ACTIONS.seek(${seconds})`);
  await until(`(() => { const video = document.getElementById('video'); return video.readyState >= 2 && !video.seeking && Math.abs(video.currentTime - ${seconds}) < 0.05; })()`, `seek to ${seconds}`);
  await pause(300);
  await evaluate(`ACTIONS.setView({yaw: ${yawDegrees} * Math.PI / 180, pitch: ${pitchDegrees} * Math.PI / 180, fieldOfView: ${fieldOfViewDegrees} * Math.PI / 180, projection: '${projection}'})`);
  const probe = await evaluate('ACTIONS.probe()');
  // the picture keeps its drawing buffer, so the canvas can be read straight back
  const url = await evaluate(`document.getElementById('picture').toDataURL('image/png')`);
  fs.writeFileSync(`${outPrefix}_${seconds}.png`, Buffer.from(url.split(',')[1], 'base64'));
  console.log(seconds, 'visibility', probe.visibility, 'readyState', probe.readyState, 'graphics', JSON.stringify(probe.graphics), 'fitted', !!probe.fit,
              'ground', probe.ground ? `${probe.ground.heightMetres.toFixed(2)} m` : 'none');
}
await send('Target.closeTarget', {targetId: target.id}).catch(() => {});
socket.close();
