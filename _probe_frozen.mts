import { createOwnAnimation } from './src/client/pet/animation/animation.ts';

class FakeVideo {
  loop = true; muted = false; autoplay = false; playsInline = false; src = '';
  onended: any = null; onerror: any = null; style: any = {}; paused = true;
  listeners = new Map<string, Array<(e: any) => void>>();
  playCalls = 0; loadCalls = 0; classes = new Set<string>();
  classList = { add: (n: string) => this.classes.add(n), remove: (n: string) => this.classes.delete(n), contains: (n: string) => this.classes.has(n) };
  addEventListener(t: string, l: any) { const a = this.listeners.get(t) ?? []; a.push(l); this.listeners.set(t, a); }
  removeEventListener(t: string, l: any) { const a = this.listeners.get(t) ?? []; this.listeners.set(t, a.filter((x) => x !== l)); }
  fire(t: string) { for (const l of this.listeners.get(t) ?? []) l({ currentTarget: this }); }
  play() { this.playCalls++; this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
  load() { this.loadCalls++; }
}

const A = new FakeVideo(); const B = new FakeVideo();
const requests: any[] = []; const reports: any[] = [];
const anim = createOwnAnimation({
  videoA: () => A as any, videoB: () => B as any,
  cfg: () => ({ id: 'p', assetRoot: 'duck', animations: { idle: ['idle'], turn: [], drag: [], clicks: [], moves: { default: {}, actions: [] }, categories: [], events: {} } as any }),
  currentAnim: () => 'idle', workStatus: () => null, facing: () => 'left',
  report: (id, s, r) => reports.push({ id, s, r }), clearCuePlayback: () => {},
  onFrontReady: () => {}, onEnded: () => {}, isDragging: () => false, initiallyFrozen: false,
  loader: { load(url: string, h: any) { requests.push({ url, h }); }, abortAll() {}, release() {} } as any,
});

anim.setFrozen(true);
console.log('front0', anim.frontVideo() === A ? 'A' : analyser(anim.frontVideo()));
anim.switchTo('seg1', true, 'pb1');
requests[0].h.onObjectUrl('blob:1');
B.fire('loadeddata');
await Promise.resolve();
console.log('after seg1 front=', anim.frontVideo() === B ? 'B' : 'A', 'B.play=', B.playCalls, 'B.paused=', B.paused, 'reports=', JSON.stringify(reports));
anim.switchTo('seg2', true, 'pb2');
requests[1].h.onObjectUrl('blob:2');
A.fire('loadeddata');
await Promise.resolve();
console.log('after seg2 front=', anim.frontVideo() === A ? 'A' : 'B', 'A.play=', A.playCalls, 'reports=', JSON.stringify(reports));

function analyser(x: any) { return x === null ? 'null' : 'other'; }
