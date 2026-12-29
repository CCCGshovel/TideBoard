// Run the archived single-file app with a minimal DOM. No external packages.
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const assert = require('node:assert/strict')

class Element {
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase()
    this.classList = { add() {}, remove() {}, toggle() {}, contains() { return false } }
    this.children = []
    this.style = {}
    this.dataset = {}
    this.parentElement = { clientWidth: 900, clientHeight: 440 }
    this.clientWidth = 950
    this.scrollLeft = 0
    this.value = ''
  }
  append(...items) { this.children.push(...items) }
  replaceChildren(...items) { this.children = items }
  scrollIntoView() {}
  pause() {}
  remove() {}
  removeAttribute() {}
  insertBefore() {}
  load() {}
}

const nodes = Object.create(null)
const document = {
  getElementById: id => nodes[id] ??= new Element(),
  createElement: tag => new Element(tag),
  createTextNode: text => text,
  querySelectorAll: () => [],
  querySelector: () => null
}
const ctx = vm.createContext({
  document, window: {}, onbeforeunload: null, Image: Element, Element,
  Blob, URL, atob, TextEncoder, console, confirm: () => true,
  setTimeout() {}, clearTimeout() {}, cancelAnimationFrame() {}
})
const run = code => vm.runInContext(code, ctx)
const html = fs.readFileSync(path.join(__dirname, 'TideBoard.html'), 'utf8')
for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) run(m[1])

// Asset identifiers can change after reloading. Compare the resolved references.
function snapshot() {
  return JSON.parse(run('JSON.stringify(P, (k, v) => k === "id" ? byID(v)?.name : v)'))
}

async function verify() {
  const initial = snapshot()
  assert.equal(initial.len, 535)
  assert.equal(initial.shots.length, 12)
  assert.equal(run('files.size'), 10)
  assert.equal(run('fmt(P.len)'), '00:22:07')
  assert.equal(run('P.shots.map(s => byID(s.id)?.kind?.[0] || "-").join("")'), 'iiiii--iiiiv')
  run('go(24); split()')
  assert.equal(run('P.shots[1].start'), 24)
  run('merge()')
  assert.equal(run('P.shots.length'), 12)
  run('back(); back()')
  assert.deepEqual(snapshot(), initial)
  run('go(37); var result; download = b => result = b; save()')
  const original = ctx.result
  run('go(12); split()')
  await run('openFile(result)')
  assert.deepEqual(snapshot(), initial)
  assert.equal(run('frame'), 37)
  assert.equal(run('files.size'), 10)
  run('save()')
  async function media(blob) {
    const bytes = Buffer.from(await blob.arrayBuffer())
    return bytes.subarray(4 + bytes.readUInt32LE())
  }
  assert.deepEqual(await media(ctx.result), await media(original))
  console.log('TideBoard v0.1 OK')
}

verify().catch(error => {
  console.error(error)
  process.exitCode = 1
})
