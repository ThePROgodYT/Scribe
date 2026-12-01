// GENERATED FILE. Do not edit by hand. Built from web/src and backend/compiler by backend/compiler/build.mjs (rolldown).
// source-hash: 4a8706612a156766d129774cef9bc18d95f512b2a0ca256549f47eccf9cf9e5e
// web/src/core/air/canonical.ts
function canonical(x) {
	if (x === null || typeof x !== "object") return JSON.stringify(x) ?? "null";
	if (Array.isArray(x)) return `[${x.map(canonical).join(",")}]`;
	const o = x;
	return `{${Object.keys(o).filter((k) => o[k] !== void 0).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
}
const clone$4 = (x) => x === void 0 ? x : JSON.parse(JSON.stringify(x));
function deepFreeze(x) {
	if (x !== null && typeof x === "object" && !Object.isFrozen(x)) {
		Object.freeze(x);
		for (const v of Object.values(x)) deepFreeze(v);
	}
	return x;
}

// web/src/core/air/sha256.ts
const K = new Uint32Array([
	0x428a2f98,
	0x71374491,
	0xb5c0fbcf,
	0xe9b5dba5,
	961987163,
	0x59f111f1,
	0x923f82a4,
	0xab1c5ed5,
	0xd807aa98,
	310598401,
	607225278,
	0x550c7dc3,
	0x72be5d74,
	0x80deb1fe,
	0x9bdc06a7,
	0xc19bf174,
	0xe49b69c1,
	0xefbe4786,
	0xfc19dc6,
	604807628,
	770255983,
	0x4a7484aa,
	0x5cb0a9dc,
	0x76f988da,
	0x983e5152,
	0xa831c66d,
	0xb00327c8,
	0xbf597fc7,
	0xc6e00bf3,
	0xd5a79147,
	0x6ca6351,
	338241895,
	666307205,
	773529912,
	0x4d2c6dfc,
	0x53380d13,
	0x650a7354,
	0x766a0abb,
	0x81c2c92e,
	0x92722c85,
	0xa2bfe8a1,
	0xa81a664b,
	0xc24b8b70,
	0xc76c51a3,
	0xd192e819,
	0xd6990624,
	0xf40e3585,
	275423344,
	430227734,
	506948616,
	659060556,
	883997877,
	958139571,
	0x4ed8aa4a,
	0x5b9cca4f,
	0x682e6ff3,
	0x748f82ee,
	0x78a5636f,
	0x84c87814,
	0x8cc70208,
	0x90befffa,
	0xa4506ceb,
	0xbef9a3f7,
	0xc67178f2
]);
const sha256 = (text) => sha256Bytes(new TextEncoder().encode(text));
function sha256Bytes(msg) {
	const bitLen = msg.length * 8;
	const padLen = msg.length + 9 + 63 >> 6 << 6;
	const buf = new Uint8Array(padLen);
	buf.set(msg);
	buf[msg.length] = 128;
	const dv = new DataView(buf.buffer);
	dv.setUint32(padLen - 4, bitLen >>> 0);
	dv.setUint32(padLen - 8, Math.floor(bitLen / 2 ** 32));
	const H = new Uint32Array([
		0x6a09e667,
		0xbb67ae85,
		0x3c6ef372,
		0xa54ff53a,
		0x510e527f,
		0x9b05688c,
		528734635,
		0x5be0cd19
	]);
	const W = /* @__PURE__ */ new Uint32Array(64);
	const rotr = (x, n) => x >>> n | x << 32 - n;
	for (let off = 0; off < padLen; off += 64) {
		for (let i = 0; i < 16; i++) W[i] = dv.getUint32(off + i * 4);
		for (let i = 16; i < 64; i++) {
			const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ W[i - 15] >>> 3;
			const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ W[i - 2] >>> 10;
			W[i] = W[i - 16] + s0 + W[i - 7] + s1 >>> 0;
		}
		let [a, b, c, d, e, f, g, h] = H;
		for (let i = 0; i < 64; i++) {
			const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
			const ch = e & f ^ ~e & g;
			const t1 = h + S1 + ch + K[i] + W[i] >>> 0;
			const t2 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + (a & b ^ a & c ^ b & c) >>> 0;
			h = g;
			g = f;
			f = e;
			e = d + t1 >>> 0;
			d = c;
			c = b;
			b = a;
			a = t1 + t2 >>> 0;
		}
		H[0] += a;
		H[1] += b;
		H[2] += c;
		H[3] += d;
		H[4] += e;
		H[5] += f;
		H[6] += g;
		H[7] += h;
	}
	return [...H].map((x) => x.toString(16).padStart(8, "0")).join("");
}

// web/src/core/air/types.ts
var PolicyError = class extends Error {
	code;
	constructor(code, message) {
		super(message);
		this.code = code;
	}
};

// web/src/core/air/ledger.ts
const GENESIS$1 = "0".repeat(64);
const ENTRY_KEYS = /* @__PURE__ */ new Set([
	"seq",
	"ts",
	"layer",
	"source",
	"kind",
	"text",
	"prevHash",
	"hash"
]);
const entryHash$1 = (prev, { seq, ts, layer, source, kind, text }) => sha256(prev + JSON.stringify({
	seq,
	ts,
	layer,
	source,
	kind,
	text
}));
function ledgerFault(entries, head) {
	let prev = GENESIS$1;
	for (let i = 0; i < entries.length; i++) {
		const e = entries[i];
		const { seq } = e;
		const extra = Object.keys(e).find((k) => !ENTRY_KEYS.has(k));
		if (extra) return `entry ${i + 1} has an unknown field "${extra}"`;
		if (seq !== i + 1) return `entry ${i + 1} is numbered ${seq}`;
		if (e.prevHash !== prev) return `entry ${i + 1} does not follow the entry before it`;
		if (entryHash$1(prev, e) !== e.hash) return `entry ${i + 1} was altered`;
		prev = e.hash;
	}
	return head !== void 0 && head !== prev ? "it does not end at the recorded head" : void 0;
}
var Ledger = class {
	entries = [];
	#guard;
	attachGuard(guard) {
		if (this.#guard) throw new PolicyError("policy_forbidden", "This ledger is already locked to an exam session.");
		this.#guard = guard;
	}
	append(text, opts = {}) {
		this.#guard?.(text, opts);
		const prevHash = this.entries.length ? this.entries[this.entries.length - 1].hash : GENESIS$1;
		const body = {
			seq: this.entries.length + 1,
			ts: opts.ts ?? Date.now(),
			layer: opts.layer ?? "L1",
			source: opts.source ?? "keyboard text",
			kind: opts.kind ?? "dictation",
			text
		};
		const hash = entryHash$1(prevHash, body);
		const entry = Object.freeze({
			...body,
			prevHash,
			hash
		});
		this.entries.push(entry);
		return entry;
	}
	get(seq) {
		return this.entries[seq - 1];
	}
	all() {
		return [...this.entries];
	}
	head() {
		return this.entries.length ? this.entries[this.entries.length - 1].hash : GENESIS$1;
	}
	verify() {
		return ledgerFault(this.entries) === void 0;
	}
};

// web/src/core/air/policy.ts
const MATRIX = {
	practice: [
		"dictation",
		"notation",
		"polish",
		"content_proposals",
		"notation_checks",
		"consistency_feedback",
		"content_questions",
		"notation_questions",
		"oral_defence",
		"tutoring",
		"translation",
		"knowledge_graph",
		"read_questions",
		"timer",
		"algebra_rewrite"
	],
	scribe: [
		"dictation",
		"notation",
		"notation_checks",
		"notation_questions",
		"read_questions",
		"timer"
	],
	assessment: [
		"dictation",
		"notation",
		"notation_checks",
		"notation_questions",
		"read_questions",
		"timer"
	]
};
function can(mode, cap) {
	return MATRIX[mode].includes(cap);
}
function requireCap(mode, cap, what) {
	if (!can(mode, cap)) throw new PolicyError("policy_forbidden", `${what} is not available in ${mode} mode.`);
}
const EXAM_ALLOWED = ["T0", "T1"];
const EXAM_SETTABLE = [
	"source",
	"amber",
	"spoken_names",
	"lang"
];
function validateOp(op, mode, groundedInLedger) {
	if (mode !== "practice") {
		if (op.transform === "T3" || op.transform === "T4") throw new PolicyError("policy_forbidden", `${op.transform} changes are never allowed in ${mode} mode.`);
		if (!EXAM_ALLOWED.includes(op.transform)) throw new PolicyError("policy_forbidden", `Language polish (T2) is off in ${mode} mode.`);
		if (op.actor === "ai_proposal") throw new PolicyError("policy_forbidden", `AI proposals are not allowed in ${mode} mode.`);
		if (op.kind === "set_attr" && !EXAM_SETTABLE.includes(op.attr ?? "")) throw new PolicyError("ungrounded", `"${op.attr}" cannot be set directly in ${mode} mode (grounding check).`);
		if (op.kind === "insert" && op.node) {
			const refs = op.node.source.utterances;
			if (!refs.length || !refs.every((r) => groundedInLedger(r.id))) throw new PolicyError("ungrounded", "Every output must map to the student’s own words (grounding check).");
		}
	}
}

// web/src/core/air/grounding.ts
const KEYS = /* @__PURE__ */ new Set([
	"id",
	"type",
	"parent",
	"order",
	"role",
	"spoken_names",
	"payload",
	"claims",
	"derived_from",
	"source",
	"validation",
	"confidence",
	"version",
	"amber",
	"original",
	"aiTouched",
	"lang"
]);
const ID = /^[a-z]_[a-z0-9]+$/;
const same$5 = (a, b) => canonical(a ?? null) === canonical(b ?? null);
function groundingFault(node, rules, ctx) {
	const refs = node.source?.utterances;
	if (!Array.isArray(refs) || !refs.length) return "it cites no words";
	for (const r of refs) {
		const e = ctx.entry(r.id);
		if (!e) return `it cites Layer A #${r.id}, which does not exist`;
		const [a, b] = Array.isArray(r.span) ? r.span : [NaN, NaN];
		if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b <= a || b > e.text.length) return `it cites a span outside Layer A #${r.id}`;
	}
	if (Object.keys(node.source).some((k) => k !== "utterances" && k !== "transform")) return "its source record has unknown fields";
	if (node.source.transform !== "T0" && node.source.transform !== "T1") return `its source is classed ${node.source.transform}`;
	if (node.aiTouched) return "it is AI-touched";
	const extra = Object.keys(node).find((k) => !KEYS.has(k));
	if (extra) return `it has an unknown field "${extra}"`;
	if (!ID.test(node.id) || node.parent !== null && !ID.test(node.parent) || !/^a\d+$/.test(node.order)) return "its id, parent or order is malformed";
	if (!Array.isArray(node.claims) || node.claims.length) return "it carries claims outside its payload";
	if (!node.derived_from.every((d) => ID.test(d))) return "its derived_from edges are malformed";
	const rule = rules.get(node.type);
	if (!rule) return `no grounding rule is registered for "${node.type}"`;
	let want;
	try {
		want = rule(node, ctx);
	} catch (e) {
		return `its words could not be recompiled (${e.message})`;
	}
	if (typeof want === "string") return want;
	if (!same$5(node.payload, want.payload)) return "its content is not what the cited words compile to";
	const names = want.spoken_names;
	if (!(names.length && names[0] instanceof RegExp ? node.spoken_names.length > 0 && node.spoken_names.every((n) => names.some((re) => re.test(n))) : same$5(node.spoken_names, names))) return "its spoken names are not registered names";
	if (!same$5(node.role, want.role)) return "its role is not the registered role";
	if (!same$5(node.confidence, want.confidence ?? { parse: 1 })) return "its confidence record was not produced by the parser";
	if (!!node.amber !== !!want.amber) return "its amber flag does not match";
	if (!same$5(node.lang, want.lang)) return "its language record does not match";
	if (want.utterances && !same$5(refs, want.utterances)) return "its sources are not the words it was compiled from";
}

// web/src/core/air/store.ts
const GENESIS = "0".repeat(64);
function opHash(op) {
	const { hash: _drop, ...rest } = op;
	return sha256(canonical(rest));
}
function opLogFault(ops, head) {
	let prev = GENESIS;
	for (let i = 0; i < ops.length; i++) {
		const o = ops[i];
		if (o.seq !== i + 1) return `op ${i + 1} is numbered ${o.seq}`;
		if (o.prevHash !== prev) return `op ${i + 1} does not follow the op before it`;
		if (opHash(o) !== o.hash) return `op ${i + 1} was altered`;
		prev = o.hash;
	}
	return head !== void 0 && head !== prev ? "it does not end at the recorded head" : void 0;
}
const NO_VERDICT = {
	status: "unchecked",
	checks: []
};
let idCounter = 0;
function newId(prefix = "n") {
	idCounter += 1;
	return `${prefix}_${Date.now().toString(36).slice(-4)}${idCounter.toString(36).padStart(3, "0")}`;
}
var AirStore = class {
	ledger = new Ledger();
	nodes = /* @__PURE__ */ new Map();
	log = [];
	undoStack = [];
	redoStack = [];
	groupCounter = 0;
	headHash = GENESIS;
	validators = /* @__PURE__ */ new Map();
	grounding = /* @__PURE__ */ new Map();
	listeners = /* @__PURE__ */ new Set();
	lastChange;
	lastTouched;
	version = 0;
	#mode;
	#lock;
	#admitted = 0;
	constructor(mode = "practice") {
		this.#mode = mode;
	}
	get mode() {
		return this.#mode;
	}
	set mode(mode) {
		this.requireUnlocked("Changing the mode");
		this.#mode = mode;
	}
	attachLock(lock) {
		this.requireUnlocked("Replacing the exam lock");
		this.ledger.attachGuard((text, opts) => {
			const why = this.closedReason();
			if (!why) return;
			lock.late({
				text,
				channel: opts.kind ?? "dictation",
				layer: opts.layer,
				source: opts.source
			});
			throw new PolicyError("session_closed", why);
		});
		Object.defineProperty(this, "ledger", {
			value: this.ledger,
			writable: false,
			configurable: false,
			enumerable: true
		});
		this.#lock = Object.freeze({ ...lock });
	}
	get locked() {
		return !!this.#lock;
	}
	closedReason() {
		return this.#admitted ? void 0 : this.#lock?.closed();
	}
	refuseWords(input) {
		this.#lock?.late(input);
	}
	admit(run) {
		this.requireOpen("input");
		this.#admitted++;
		try {
			return run();
		} finally {
			this.#admitted--;
		}
	}
	requireUnlocked(what) {
		if (!this.#lock) return;
		this.#lock.refused(what);
		throw new PolicyError("policy_forbidden", `${what} is not allowed in an exam.`);
	}
	requireOpen(what) {
		const why = this.closedReason();
		if (!why) return;
		this.#lock.refused(what);
		throw new PolicyError("session_closed", why);
	}
	get(id) {
		return this.nodes.get(id);
	}
	all() {
		return [...this.nodes.values()].sort((a, b) => a.order < b.order ? -1 : a.order > b.order ? 1 : 0);
	}
	childrenOf(parent) {
		return this.all().filter((n) => n.parent === parent);
	}
	ops() {
		return [...this.log];
	}
	headSeq() {
		return this.log.length;
	}
	head() {
		return this.headHash;
	}
	subscribe(fn) {
		this.listeners.add(fn);
		return () => this.listeners.delete(fn);
	}
	emit() {
		this.version++;
		for (const l of this.listeners) l();
	}
	registerValidator(typePrefix, v) {
		this.requireUnlocked("Changing the checks");
		this.validators.set(typePrefix, v);
	}
	registerGrounding(type, rule) {
		this.requireUnlocked("Changing the grounding rules");
		this.grounding.set(type, rule);
	}
	groundingCtx() {
		return {
			entry: (seq) => this.ledger.get(seq),
			entries: () => this.ledger.all(),
			nodes: () => this.all(),
			mode: this.mode
		};
	}
	withheld(id) {
		const n = this.nodes.get(id);
		if (!n || this.mode === "practice") return void 0;
		return groundingFault(n, this.grounding, this.groundingCtx());
	}
	setMode(mode) {
		this.requireUnlocked("Changing the mode");
		if (mode !== this.mode) {
			this.undoStack = [];
			this.redoStack = [];
		}
		this.mode = mode;
		this.revalidate(this.all().map((n) => n.id));
		this.emit();
	}
	orderCounter = 0;
	nextOrder() {
		this.orderCounter += 1;
		return `a${this.orderCounter.toString().padStart(6, "0")}`;
	}
	downstream(ids) {
		const out = /* @__PURE__ */ new Set();
		const queue = [...ids];
		while (queue.length) {
			const cur = queue.shift();
			for (const n of this.nodes.values()) if (n.derived_from.includes(cur) && !out.has(n.id) && !ids.includes(n.id)) {
				out.add(n.id);
				queue.push(n.id);
			}
		}
		return [...out];
	}
	revalidate(ids) {
		for (const id of ids) {
			const n = this.nodes.get(id);
			if (!n) continue;
			const v = [...this.validators.entries()].find(([prefix]) => n.type.startsWith(prefix))?.[1];
			if (v) this.nodes.set(id, deepFreeze({
				...n,
				validation: clone$4(v(n, this))
			}));
		}
	}
	applyRaw(spec) {
		const { kind, target } = spec;
		switch (kind) {
			case "insert":
				if (!spec.node) throw new Error("insert needs a node");
				if (spec.node.id !== target) throw new Error("insert target and node id differ");
				if (this.nodes.has(target)) throw new Error(`node ${target} exists`);
				this.nodes.set(target, deepFreeze(clone$4(spec.node)));
				return;
			case "delete": {
				const n = this.nodes.get(target);
				if (!n) throw new Error(`no node ${target}`);
				this.nodes.delete(target);
				return clone$4(this.#lock ? {
					...n,
					validation: NO_VERDICT
				} : n);
			}
			case "replace_subtree": {
				const n = this.nodes.get(target);
				if (!n) throw new Error(`no node ${target}`);
				this.nodes.set(target, deepFreeze({
					...n,
					payload: clone$4(spec.after),
					version: n.version + 1
				}));
				return clone$4(n.payload);
			}
			case "set_attr": {
				const n = this.nodes.get(target);
				if (!n || !spec.attr) throw new Error(`bad set_attr on ${target}`);
				this.nodes.set(target, deepFreeze({
					...n,
					[spec.attr]: clone$4(spec.after),
					version: n.version + 1
				}));
				return clone$4(n[spec.attr]);
			}
			case "move": {
				const n = this.nodes.get(target);
				if (!n) throw new Error(`no node ${target}`);
				this.nodes.set(target, deepFreeze({
					...n,
					order: String(spec.after)
				}));
				return n.order;
			}
		}
	}
	inverseOf(spec, before) {
		const base = {
			target: spec.target,
			transform: spec.transform,
			actor: spec.actor,
			label: `undo: ${spec.label ?? spec.kind}`
		};
		switch (spec.kind) {
			case "insert": return {
				...base,
				kind: "delete"
			};
			case "delete": return {
				...base,
				kind: "insert",
				node: before
			};
			case "replace_subtree": return {
				...base,
				kind: "replace_subtree",
				after: before,
				path: spec.path
			};
			case "set_attr": return {
				...base,
				kind: "set_attr",
				attr: spec.attr,
				after: before
			};
			case "move": return {
				...base,
				kind: "move",
				after: before
			};
		}
	}
	record(spec, before, group) {
		const op = clone$4({
			...spec,
			seq: this.log.length + 1,
			group,
			before,
			inverse: this.inverseOf(spec, before),
			ts: Date.now(),
			prevHash: this.headHash
		});
		const full = deepFreeze({
			...op,
			hash: opHash(op)
		});
		this.log.push(full);
		this.headHash = full.hash;
		return full;
	}
	apply(specs, label, opts = {}) {
		this.requireOpen(`change "${label}"`);
		if (this.#lock) specs = specs.map((s) => s.kind === "insert" && s.node ? {
			...s,
			node: {
				...s.node,
				validation: NO_VERDICT
			}
		} : s);
		if (opts.baseSeq !== void 0 && opts.baseSeq !== this.log.length) throw new PolicyError("stale_base", `Your edit was based on version ${opts.baseSeq}, but the document is at ${this.log.length}.`);
		const grounded = (seq) => !!this.ledger.get(seq);
		for (const s of specs) validateOp(s, this.mode, grounded);
		const saved = new Map(this.nodes);
		const done = [];
		try {
			for (const s of specs) done.push({
				spec: s,
				before: this.applyRaw(s)
			});
			if (this.mode !== "practice") this.requireGrounded(specs, saved);
		} catch (e) {
			this.nodes = saved;
			throw e;
		}
		const group = ++this.groupCounter;
		for (const d of done) this.record(d.spec, d.before, group);
		if (!opts.skipUndo) {
			this.undoStack.push(group);
			this.redoStack = [];
		}
		return this.afterChange(group, label, specs);
	}
	requireGrounded(specs, saved) {
		for (const s of specs) {
			const n = s.kind === "insert" ? this.nodes.get(s.target) : void 0;
			if (!n) continue;
			if (n.original !== void 0 && canonical(n.original) !== canonical(s.node.payload)) throw new PolicyError("ungrounded", `Refused: "${n.type}" declares an original that differs from its content (grounding check).`);
			this.nodes.set(n.id, deepFreeze({
				...n,
				validation: {
					status: "unchecked",
					checks: []
				}
			}));
		}
		const touched = [...new Set(specs.map((s) => s.target))].filter((id) => this.nodes.has(id));
		const ctx = this.groundingCtx();
		for (const id of [...touched, ...this.downstream(touched)]) {
			const n = this.nodes.get(id);
			const fault = groundingFault(n, this.grounding, ctx);
			if (!fault) continue;
			if (!touched.includes(id) && groundingFault(saved.get(id), this.grounding, {
				...ctx,
				nodes: () => [...saved.values()]
			})) continue;
			throw new PolicyError("ungrounded", `Refused in ${this.mode} mode. Every output must map to the student’s own words, and for "${n.type}" ${fault} (grounding check).`);
		}
	}
	afterChange(group, label, specs) {
		const targets = [...new Set(specs.map((s) => s.target))];
		const direct = targets.filter((id) => this.nodes.has(id));
		const refreshed = this.downstream(targets);
		this.revalidate([...direct, ...refreshed]);
		this.lastChange = {
			group,
			label,
			nodes: direct,
			refreshed
		};
		this.lastTouched = this.touchedBy(specs, direct);
		this.emit();
		return this.lastChange;
	}
	touchedBy(specs, direct) {
		const content = specs.filter((s) => s.kind !== "set_attr" && this.nodes.has(s.target)).map((s) => s.target);
		const authored = content.filter((id) => !this.nodes.get(id).role?.startsWith("projection."));
		const id = authored[authored.length - 1] ?? content[content.length - 1];
		if (id) return id;
		if (specs.some((s) => s.kind === "delete")) return void 0;
		return direct[direct.length - 1] ?? this.lastTouched;
	}
	merged(groups) {
		if (groups.length < 2) return groups[0];
		const nodes = [...new Set(groups.flatMap((g) => g.nodes))].filter((id) => this.nodes.has(id));
		const refreshed = [...new Set(groups.flatMap((g) => g.refreshed))].filter((id) => this.nodes.has(id) && !nodes.includes(id));
		this.lastChange = {
			...groups[groups.length - 1],
			nodes,
			refreshed
		};
		return this.lastChange;
	}
	undoDepth() {
		return this.undoStack.length;
	}
	redoDepth() {
		return this.redoStack.length;
	}
	canUndo() {
		return this.undoStack.length > 0;
	}
	canRedo() {
		return this.redoStack.length > 0;
	}
	undo(count = 1) {
		this.requireOpen("undo");
		const groups = [];
		for (let i = 0; i < count && this.undoStack.length; i++) {
			const g = this.undoStack.pop();
			const ops = this.log.filter((o) => o.group === g).reverse();
			const group = ++this.groupCounter;
			for (const o of ops) {
				const before = this.applyRaw(o.inverse);
				this.record({
					...o.inverse,
					label: `undo ${o.label ?? o.kind}`
				}, before, group);
			}
			this.redoStack.push(g);
			groups.push(this.afterChange(group, `undo ${ops[0]?.label ?? ""}`.trim(), ops.map((o) => o.inverse)));
		}
		return this.merged(groups);
	}
	redo(count = 1) {
		this.requireOpen("redo");
		const groups = [];
		for (let i = 0; i < count && this.redoStack.length; i++) {
			const g = this.redoStack.pop();
			const ops = this.log.filter((o) => o.group === g);
			const group = ++this.groupCounter;
			for (const o of ops) {
				const spec = {
					kind: o.kind,
					target: o.target,
					node: o.node,
					path: o.path,
					attr: o.attr,
					after: o.after,
					transform: o.transform,
					actor: o.actor,
					label: o.label
				};
				const before = this.applyRaw(spec);
				this.record({
					...spec,
					label: `redo ${o.label ?? o.kind}`
				}, before, group);
			}
			this.undoStack.push(g);
			groups.push(this.afterChange(group, `redo ${ops[0]?.label ?? ""}`.trim(), ops));
		}
		return this.merged(groups);
	}
	verifyLog() {
		return opLogFault(this.log, this.headHash) === void 0;
	}
	snapshot() {
		return clone$4(this.all());
	}
	reset(mode) {
		this.requireUnlocked("Starting a new document");
		const group = ++this.groupCounter;
		for (const n of this.all()) {
			const spec = {
				kind: "delete",
				target: n.id,
				transform: "T0",
				actor: "student",
				label: "new document"
			};
			this.record(spec, this.applyRaw(spec), group);
		}
		this.undoStack = [];
		this.redoStack = [];
		this.lastChange = void 0;
		this.lastTouched = void 0;
		if (mode) this.mode = mode;
		this.emit();
	}
};
function makeNode(partial, store) {
	return {
		id: partial.id ?? newId(),
		type: partial.type,
		parent: partial.parent ?? null,
		order: partial.order ?? store.nextOrder(),
		role: partial.role,
		spoken_names: partial.spoken_names ?? [],
		payload: partial.payload,
		claims: partial.claims ?? [],
		derived_from: partial.derived_from ?? [],
		source: partial.source ?? {
			utterances: [],
			transform: "T0"
		},
		validation: partial.validation ?? {
			status: "unchecked",
			checks: []
		},
		confidence: partial.confidence ?? { parse: 1 },
		version: 1,
		amber: partial.amber,
		original: partial.original ?? clone$4(partial.payload),
		aiTouched: partial.aiTouched
	};
}

// web/src/core/math/print.ts
const GREEK_LATEX = /* @__PURE__ */ new Set([
	"alpha",
	"beta",
	"gamma",
	"delta",
	"epsilon",
	"theta",
	"lambda",
	"mu",
	"pi",
	"rho",
	"sigma",
	"tau",
	"phi",
	"omega"
]);
const GREEK_CHAR = {
	alpha: "α",
	beta: "β",
	gamma: "γ",
	delta: "δ",
	epsilon: "ε",
	theta: "θ",
	lambda: "λ",
	mu: "μ",
	pi: "π",
	rho: "ρ",
	sigma: "σ",
	tau: "τ",
	phi: "φ",
	omega: "ω"
};
function prec$1(n) {
	switch (n.k) {
		case "eq": return 1;
		case "add": return 10;
		case "mul":
		case "div":
		case "int":
		case "deriv": return 20;
		case "neg": return 25;
		case "pow": return 30;
		default: return 100;
	}
}
const fmtNum$1 = (v) => Number.isInteger(v) ? String(v) : String(+v.toFixed(6));
function toText(n) {
	const w = (c, cond) => cond ? `(${toText(c)})` : toText(c);
	switch (n.k) {
		case "num": return fmtNum$1(n.v);
		case "sym": return n.name;
		case "add": return n.args.map((a, i) => {
			if (i === 0) return w(a, prec$1(a) <= 10);
			if (a.k === "neg") return ` - ${w(a.arg, prec$1(a.arg) <= 10)}`;
			return ` + ${w(a, prec$1(a) <= 10)}`;
		}).join("");
		case "mul": return n.args.map((a) => w(a, prec$1(a) <= 20)).join("*");
		case "neg": return `-${w(n.arg, prec$1(n.arg) <= 25)}`;
		case "div": return `${w(n.num, prec$1(n.num) < 100)}/${w(n.den, prec$1(n.den) < 100)}`;
		case "pow": return `${w(n.base, prec$1(n.base) < 100)}^${w(n.exp, prec$1(n.exp) < 100)}`;
		case "fn": return `${n.name}(${toText(n.arg)})`;
		case "int": return `∫(${toText(n.body)}) d${n.v}`;
		case "deriv": return `d/d${n.v}(${toText(n.body)})`;
		case "eq": return `${toText(n.lhs)} = ${toText(n.rhs)}`;
	}
}
function toLatex(n) {
	const paren = (s) => `\\left(${s}\\right)`;
	const w = (c, cond) => cond ? paren(toLatex(c)) : toLatex(c);
	switch (n.k) {
		case "num": return fmtNum$1(n.v);
		case "sym": return GREEK_LATEX.has(n.name) ? `\\${n.name}` : n.name;
		case "add": return n.args.map((a, i) => {
			if (i === 0) return w(a, a.k === "eq");
			if (a.k === "neg") return ` - ${w(a.arg, prec$1(a.arg) <= 10)}`;
			return ` + ${w(a, prec$1(a) <= 10)}`;
		}).join("");
		case "mul": {
			let s = "";
			n.args.forEach((a, i) => {
				const part = w(a, prec$1(a) <= 10 || i > 0 && a.k === "neg");
				if (i === 0) s = part;
				else s += a.k === "num" ? ` \\cdot ${part}` : ` ${part}`;
			});
			return s;
		}
		case "neg": return `-${w(n.arg, prec$1(n.arg) <= 10)}`;
		case "div": return `\\frac{${toLatex(n.num)}}{${toLatex(n.den)}}`;
		case "pow": return `${n.base.k === "fn" && n.base.name !== "sqrt" ? paren(toLatex(n.base)) : w(n.base, prec$1(n.base) < 100)}^{${toLatex(n.exp)}}`;
		case "fn":
			if (n.name === "sqrt") return `\\sqrt{${toLatex(n.arg)}}`;
			return `\\${n.name}${prec$1(n.arg) >= 100 ? ` ${toLatex(n.arg)}` : paren(toLatex(n.arg))}`;
		case "int": return `\\int ${w(n.body, prec$1(n.body) <= 10)} \\, d${n.v}`;
		case "deriv": return `\\frac{d}{d${n.v}}${paren(toLatex(n.body))}`;
		case "eq": return `${toLatex(n.lhs)} = ${toLatex(n.rhs)}`;
	}
}
function toPlain(n) {
	const w = (c, cond) => cond ? `(${toPlain(c)})` : toPlain(c);
	switch (n.k) {
		case "num": return fmtNum$1(n.v);
		case "sym": return GREEK_CHAR[n.name] ?? n.name;
		case "add": return n.args.map((a, i) => {
			if (i === 0) return w(a, a.k === "eq");
			if (a.k === "neg") return ` - ${w(a.arg, prec$1(a.arg) <= 10)}`;
			return ` + ${w(a, prec$1(a) <= 10)}`;
		}).join("");
		case "mul": {
			let s = "";
			n.args.forEach((a, i) => {
				const part = w(a, prec$1(a) <= 10 || i > 0 && a.k === "neg");
				if (i === 0) s = part;
				else s += n.args[i - 1].k === "num" && a.k !== "num" ? part : ` ${part}`;
			});
			return s;
		}
		case "neg": return `-${w(n.arg, prec$1(n.arg) <= 10)}`;
		case "div": return `${w(n.num, prec$1(n.num) <= 25)}/${w(n.den, prec$1(n.den) <= 25)}`;
		case "pow": return `${w(n.base, prec$1(n.base) < 100)}^${prec$1(n.exp) < 100 ? `(${toPlain(n.exp)})` : toPlain(n.exp)}`;
		case "fn": return `${n.name === "sqrt" ? "√" : n.name}(${toPlain(n.arg)})`;
		case "int": return `∫ ${toPlain(n.body)} d${n.v}`;
		case "deriv": return `d/d${n.v} (${toPlain(n.body)})`;
		case "eq": return `${toPlain(n.lhs)} = ${toPlain(n.rhs)}`;
	}
}
const WORDS = [
	"zero",
	"one",
	"two",
	"three",
	"four",
	"five",
	"six",
	"seven",
	"eight",
	"nine",
	"ten",
	"eleven",
	"twelve",
	"thirteen",
	"fourteen",
	"fifteen",
	"sixteen",
	"seventeen",
	"eighteen",
	"nineteen",
	"twenty"
];
function numberWords(v) {
	if (Number.isInteger(v) && v >= 0 && v <= 20) return WORDS[v];
	return fmtNum$1(v);
}
const SYM_SPEECH = {
	C: "C",
	e: "e"
};
const FN_SPEECH = {
	sin: "sine",
	cos: "cos",
	tan: "tan",
	ln: "natural log",
	log: "log",
	sqrt: "square root"
};
const isHalf = (n) => n.k === "div" && n.num.k === "num" && n.num.v === 1 && n.den.k === "num" && n.den.v === 2;
function compound(n) {
	return prec$1(n) < 30;
}
function brief(n) {
	switch (n.k) {
		case "num": return numberWords(n.v);
		case "sym": return SYM_SPEECH[n.name] ?? n.name;
		case "add": return n.args.map((a, i) => a.k === "neg" ? `${i ? "" : ""}minus ${brief(a.arg)}` : i ? `plus ${brief(a)}` : brief(a)).join(" ");
		case "mul": return n.args.map((a) => a.k === "add" ? `the quantity ${brief(a)},` : brief(a)).join(" ");
		case "neg": return `minus ${brief(n.arg)}`;
		case "div":
			if (isHalf(n)) return "half";
			if (compound(n.num) || compound(n.den)) return `${brief(n.num)}, over ${brief(n.den)}`;
			return `${brief(n.num)} over ${brief(n.den)}`;
		case "pow": {
			const b = compound(n.base) ? `${brief(n.base)},` : brief(n.base);
			if (n.exp.k === "num" && n.exp.v === 2) return `${b} squared`;
			if (n.exp.k === "num" && n.exp.v === 3) return `${b} cubed`;
			if (n.base.k === "sym" && n.base.name === "e") return `e to the ${brief(n.exp)}`;
			return `${b} to the power ${brief(n.exp)}`;
		}
		case "fn": return `${FN_SPEECH[n.name]} of ${brief(n.arg)}`;
		case "int": return `the integral of ${brief(n.body)}, d ${n.v}`;
		case "deriv": return `d by d ${n.v} of ${brief(n.body)}`;
		case "eq": return `${brief(n.lhs)} equals ${brief(n.rhs)}`;
	}
}
function detailed(n) {
	switch (n.k) {
		case "num":
		case "sym": return brief(n);
		case "add": return n.args.map((a, i) => a.k === "neg" ? `minus ${detailed(a.arg)}` : i ? `plus ${detailed(a)}` : detailed(a)).join(" ");
		case "mul": return n.args.map(detailed).join(" times ");
		case "neg": return `negative ${detailed(n.arg)}`;
		case "div": return `fraction: numerator ${detailed(n.num)}; denominator ${detailed(n.den)}; end fraction`;
		case "pow": return `${detailed(n.base)} raised to the power ${detailed(n.exp)}, end power`;
		case "fn": return `${FN_SPEECH[n.name]} of ${detailed(n.arg)}, end ${FN_SPEECH[n.name]}`;
		case "int": return `integral of ${detailed(n.body)}, with respect to ${n.v}, end integral`;
		case "deriv": return `derivative with respect to ${n.v} of ${detailed(n.body)}, end derivative`;
		case "eq": return `left side: ${detailed(n.lhs)}. equals. right side: ${detailed(n.rhs)}`;
	}
}
function shape(n) {
	switch (n.k) {
		case "num": return "a number";
		case "sym": return `the symbol ${brief(n)}`;
		case "add": return `a sum of ${numberWords(n.args.length)} terms`;
		case "mul": return `a product of ${numberWords(n.args.length)} factors`;
		case "neg": return `a negative ${shape(n.arg)}`;
		case "div": return "a fraction";
		case "pow": return "a power";
		case "fn": return `a ${FN_SPEECH[n.name]}`;
		case "int": return "an integral";
		case "deriv": return "a derivative";
		case "eq": return "an equation";
	}
}
function structural(n) {
	switch (n.k) {
		case "div": return `a fraction with two parts. Numerator: ${shape(n.num)}. Denominator: ${shape(n.den)}.`;
		case "eq": return `an equation. Left side: ${shape(n.lhs)}. Right side: ${shape(n.rhs)}.`;
		case "add": return `${shape(n)}: ${n.args.map(shape).join("; ")}.`;
		case "pow": return `a power. Base: ${shape(n.base)}. Exponent: ${shape(n.exp)}.`;
		case "int": return `an integral with respect to ${n.v}. Integrand: ${shape(n.body)}.`;
		default: return `${shape(n)}.`;
	}
}
function speak(n, level = "brief") {
	return (level === "brief" ? brief(n) : level === "detailed" ? detailed(n) : structural(n)).replace(/\s+,/g, ",").replace(/,,/g, ",").replace(/\s+/g, " ").trim();
}

// web/src/core/exam/log.ts
function entryHash(e) {
	const { hash: _drop, ...rest } = e;
	return sha256(canonical(rest));
}
function sessionLogFault(entries, head) {
	let prev = GENESIS$1;
	for (let i = 0; i < entries.length; i++) {
		const e = entries[i];
		if (e.seq !== i + 1) return `entry ${i + 1} is numbered ${e.seq}`;
		if (e.prevHash !== prev) return `entry ${i + 1} does not follow the entry before it`;
		if (entryHash(e) !== e.hash) return `entry ${i + 1} was altered`;
		prev = e.hash;
	}
	return head !== void 0 && head !== prev ? "it does not end at the recorded head" : void 0;
}

// web/src/core/exam/bundle.ts
const BUNDLE_FORMAT = "scribe-answer-bundle@1";
const BUNDLE_NOTICE = "These hashes show whether this file was changed after it was exported, and whether its records agree with each other. They do not show that the records are complete or were honestly made: a program that rebuilt every record and every hash would also pass. To rule that out, compare the verification hash with one noted elsewhere at sign-off. This file is not signed: signing needs the SCRIBE server. Names of examiners are as typed and were not authenticated. Times are from the candidate’s device.";
const iso = (ts) => Number.isFinite(ts) && Math.abs(ts) < 864e13 ? new Date(ts).toISOString() : `invalid time ${ts}`;
const H = (x) => sha256(canonical(x));
function replayOps(ops) {
	const nodes = /* @__PURE__ */ new Map();
	for (const o of ops) {
		const n = nodes.get(o.target);
		if (o.kind === "insert") {
			if (n || !o.node || o.node.id !== o.target) throw new Error(`op ${o.seq} cannot be replayed`);
			nodes.set(o.target, o.node);
			continue;
		}
		if (!n) throw new Error(`op ${o.seq} changes an object that does not exist`);
		if (o.kind === "delete") nodes.delete(o.target);
		else if (o.kind === "replace_subtree") nodes.set(o.target, {
			...n,
			payload: o.after,
			version: n.version + 1
		});
		else if (o.kind === "set_attr") nodes.set(o.target, {
			...n,
			[o.attr]: o.after,
			version: n.version + 1
		});
		else if (o.kind === "move") nodes.set(o.target, {
			...n,
			order: String(o.after)
		});
		else throw new Error(`op ${o.seq} has an unknown kind`);
	}
	return [...nodes.values()].sort((a, b) => a.order < b.order ? -1 : a.order > b.order ? 1 : 0).map(({ validation: _v, ...rest }) => clone$4(rest));
}
const CUT = 240;
const clip = (s) => s.length > CUT ? `${s.slice(0, CUT)}… (shortened; the full content is in the op record)` : s;
function summarise(x) {
	if (x === void 0 || x === null) return "nothing";
	if (typeof x === "string") return clip(`“${x}”`);
	if (typeof x !== "object") return String(x);
	const p = x;
	try {
		const pending = p.pending;
		if (Array.isArray(pending?.readings)) return clip(`open question: ${pending.readings.map((r) => r.label).join(" / ")}`);
		const math = (m) => toPlain(m);
		if (p.lhs && p.rhs && typeof p.lhs === "object") return clip(`${math(p.lhs)} = ${math(p.rhs)}`);
		if (p.rhs && typeof p.rhs === "object") return clip(`= ${math(p.rhs)}`);
		if (p.expr && typeof p.expr === "object") return clip(math(p.expr));
		if (typeof p.text === "string") return clip(`“${p.text}”`);
		if (Array.isArray(p.sentences) && p.sentences.every((s) => typeof s?.text === "string")) return clip(`“${p.sentences.map((s) => s.text).join(" ")}”`);
	} catch {}
	return clip(canonical(x));
}
const refs$1 = (x) => (x?.utterances ?? []).map((u) => u.id);
const nodeSummary = (n) => n ? summarise(n.payload) : "nothing";
function ends(o) {
	switch (o.kind) {
		case "insert": return {
			before: "nothing",
			after: nodeSummary(o.node)
		};
		case "delete": return {
			before: nodeSummary(o.before),
			after: "nothing"
		};
		case "replace_subtree": return {
			before: summarise(o.before),
			after: summarise(o.after)
		};
		case "move": return {
			before: `position ${String(o.before)}`,
			after: `position ${String(o.after)}`
		};
		case "set_attr": {
			if (o.attr !== "source") return {
				before: `${o.attr}: ${summarise(o.before)}`,
				after: `${o.attr}: ${summarise(o.after)}`
			};
			const say = (x) => `sources: ${refs$1(x).map((i) => `#${i}`).join(", ") || "none"}`;
			return {
				before: say(o.before),
				after: say(o.after)
			};
		}
	}
}
const effect = (s) => canonical({
	kind: s.kind,
	target: s.target,
	path: s.path,
	attr: s.attr,
	after: s.after,
	node: s.node
});
function fates(ops) {
	const groups = /* @__PURE__ */ new Map();
	for (const o of ops) groups.set(o.group, [...groups.get(o.group) ?? [], o]);
	const out = /* @__PURE__ */ new Map();
	const undoStack = [];
	let redoStack = [];
	const matches = (g, want, word, labels) => g.length === want.length && g.every((o, i) => effect(o) === effect(want[i]) && o.label === `${word} ${labels[i]}`);
	for (const [id, g] of groups) {
		const u = undoStack[undoStack.length - 1];
		const r = redoStack[redoStack.length - 1];
		const orig = (gid) => groups.get(gid);
		const label = (o) => o.label ?? o.kind;
		if (u !== void 0 && matches(g, [...orig(u)].reverse().map((o) => o.inverse), "undo", [...orig(u)].reverse().map(label))) {
			undoStack.pop();
			redoStack.push(u);
			out.set(u, {
				status: "undone",
				undoneBy: id
			});
			out.set(id, {
				status: "is an undo",
				ofGroup: u
			});
		} else if (r !== void 0 && matches(g, orig(r), "redo", orig(r).map(label))) {
			redoStack.pop();
			undoStack.push(r);
			out.set(r, { status: "stands" });
			out.set(id, {
				status: "is a redo",
				ofGroup: r
			});
		} else {
			undoStack.push(id);
			redoStack = [];
			out.set(id, { status: "stands" });
		}
	}
	return out;
}
function transformationReport(ops, transcript) {
	const fate = fates(ops);
	const names = /* @__PURE__ */ new Map();
	const cited = /* @__PURE__ */ new Map();
	for (const o of ops) {
		const set = cited.get(o.group) ?? /* @__PURE__ */ new Set();
		cited.set(o.group, set);
		if (o.kind === "insert") for (const r of refs$1(o.node?.source)) set.add(r);
		if (o.kind === "set_attr" && o.attr === "source") {
			const had = refs$1(o.before);
			for (const r of refs$1(o.after)) if (!had.includes(r)) set.add(r);
		}
	}
	return ops.map((o) => {
		const named = o.node ?? (o.kind === "delete" ? o.before : void 0);
		if (named?.spoken_names?.[0]) names.set(o.target, named.spoken_names[0]);
		const sources = [...cited.get(o.group)].sort((a, b) => a - b).map((seq) => transcript[seq - 1]).filter((e) => !!e).map((e) => ({
			seq: e.seq,
			kind: e.kind,
			text: e.text
		}));
		const answers = sources.filter((s) => s.kind === "answer");
		const answer = answers[answers.length - 1];
		return clone$4({
			op: o.seq,
			group: o.group,
			class: o.transform,
			ts: o.ts,
			time: iso(o.ts),
			actor: o.actor,
			label: o.label ?? o.kind,
			kind: o.kind,
			object: names.get(o.target) ?? o.target,
			target: o.target,
			...ends(o),
			...fate.get(o.group),
			sources,
			...answer ? { clarification: {
				seq: answer.seq,
				text: answer.text
			} } : {}
		});
	});
}
const only = (session, kind) => session.filter((e) => e.kind === kind);
function attempts(session, kind) {
	return only(session, kind).map((e) => {
		const d = e.data;
		return {
			question: d.question,
			ts: e.ts,
			text: d.text,
			channel: d.channel,
			state: d.state,
			layer: d.layer,
			source: d.source
		};
	});
}
const INTEGRITY = [
	"focus_lost",
	"focus_regained",
	"offline",
	"online",
	"input_source_changed",
	"clock_drift",
	"refused"
];
const WITHHELD_NOTE = (n) => n ? `${n} object${n === 1 ? " was" : "s were"} left out of the answer because ${n === 1 ? "it does" : "they do"} not map to the candidate’s own words. The words themselves are in the transcript, and the objects are in the op record.` : "Nothing was left out.";
function buildBundle(parts) {
	const session = clone$4([...parts.session]);
	const start = only(session, "start")[0];
	const submit = only(session, "submit")[0];
	if (!start || !submit) throw new Error("the session log has no start and submission");
	const signOff = only(session, "sign_off")[0];
	const paper = start.data.paper;
	const questions = parts.questions.map((p) => {
		const q = paper.questions.find((x) => x.id === p.id);
		if (!q) throw new Error(`question ${p.id} is not on the paper`);
		const transcript = clone$4([...p.transcript]);
		const ops = clone$4([...p.ops]);
		const ids = [...p.withheld];
		return {
			id: q.id,
			number: q.number,
			text: q.text,
			...q.marks === void 0 ? {} : { marks: q.marks },
			module: q.module,
			answer: replayOps(ops).filter((n) => !ids.includes(n.id)),
			withheld: {
				ids,
				count: ids.length,
				note: WITHHELD_NOTE(ids.length)
			},
			transcript,
			ops,
			report: transformationReport(ops, transcript)
		};
	});
	const body = {
		format: BUNDLE_FORMAT,
		notice: BUNDLE_NOTICE,
		generatedAt: iso(parts.generatedAt),
		status: signOff ? "signed off" : "submitted, not signed off",
		paper,
		questions,
		examiner: {
			withheld: questions.filter((q) => q.withheld.count).map((q) => ({
				id: q.id,
				number: q.number,
				count: q.withheld.count
			})),
			unanswered: questions.filter((q) => !q.answer.length).map((q) => q.number),
			startedAt: iso(start.ts),
			submittedAt: iso(submit.ts),
			...signOff ? {
				signedOffAt: iso(signOff.ts),
				signedOffBy: signOff.by
			} : {},
			extraTime: only(session, "extra_time").map((e) => ({
				minutes: e.data.minutes,
				reason: e.data.reason,
				by: e.by ?? ""
			})),
			pauses: only(session, "pause").length,
			integrity: session.filter((e) => INTEGRITY.includes(e.kind)).map((e) => ({
				kind: e.kind,
				ts: e.ts,
				data: e.data
			})),
			lateAttempts: attempts(session, "late_attempt"),
			earlyAttempts: attempts(session, "early_attempt")
		},
		session,
		manifest: {
			paper: H(paper),
			session: {
				count: session.length,
				head: session[session.length - 1].hash
			},
			questions: questions.map((q, i) => {
				const { transcript: t, ops: o } = q;
				return {
					id: q.id,
					question: H(paper.questions.find((x) => x.id === parts.questions[i].id)),
					ledger: {
						count: t.length,
						head: t.length ? t[t.length - 1].hash : GENESIS$1
					},
					ops: {
						count: o.length,
						head: o.length ? o[o.length - 1].hash : GENESIS$1
					},
					answer: H(q.answer),
					report: H(q.report),
					withheld: q.withheld.count
				};
			})
		}
	};
	return clone$4({
		...body,
		verificationHash: H(body)
	});
}
function differences(a, b, path = "", out = [], limit = 20) {
	if (out.length >= limit || canonical(a ?? null) === canonical(b ?? null)) return out;
	const obj = (x) => typeof x === "object" && x !== null;
	if (obj(a) && obj(b) && Array.isArray(a) === Array.isArray(b)) for (const k of /* @__PURE__ */ new Set([...Object.keys(a), ...Object.keys(b)])) {
		const p = Array.isArray(a) ? `${path}[${k}]` : path ? `${path}.${k}` : k;
		differences(a[k], b[k], p, out, limit);
	}
	else out.push(path || "the bundle");
	return out;
}
const RAW_PATH = /^(session|generatedAt|questions\[\d+\]\.(transcript|ops|withheld\.ids))\b/;
function sessionFaults(session, paper) {
	const out = [];
	let state = "draft";
	const approved = /* @__PURE__ */ new Map();
	const step = (e, from, to, actor = "examiner") => {
		if (!from.includes(state)) out.push(`Session log entry ${e.seq}: "${e.kind}" cannot follow (${state}).`);
		if (e.actor !== actor) out.push(`Session log entry ${e.seq}: "${e.kind}" was recorded for the ${e.actor}, not the ${actor}.`);
		state = to;
	};
	for (const e of session) {
		const d = e.data;
		switch (e.kind) {
			case "question_approved":
				approved.set(d.id, d.hash);
				break;
			case "question_edited":
			case "question_removed":
				approved.delete(d.question.id);
				break;
			case "start":
				step(e, ["draft"], "live");
				for (const q of paper.questions) if (approved.get(q.id) !== H(q)) out.push(`Question ${q.number}: it is not the question that was approved.`);
				break;
			case "pause":
				step(e, ["live"], "paused");
				break;
			case "resume":
				step(e, ["paused"], "live");
				break;
			case "time_up":
				step(e, ["live"], "time_up", "system");
				break;
			case "extra_time":
				step(e, [
					"live",
					"paused",
					"time_up"
				], state === "time_up" ? "live" : state);
				break;
			case "submit":
				step(e, ["live", "time_up"], "submitted", "candidate");
				break;
			case "sign_off": step(e, ["submitted"], "signed_off");
		}
	}
	return out;
}
function verifyBundle(input) {
	const problems = [];
	const add = (p) => {
		if (!problems.includes(p)) problems.push(p);
	};
	try {
		const b = typeof input === "string" ? JSON.parse(input) : clone$4(input);
		if (b?.format !== "scribe-answer-bundle@1") return {
			ok: false,
			problems: ["This is not a SCRIBE answer bundle."]
		};
		const { verificationHash, ...body } = b;
		if (H(body) !== verificationHash) add("The verification hash does not match the file.");
		const sessionFault = sessionLogFault(b.session);
		if (sessionFault) add(`The session log does not verify: ${sessionFault}.`);
		for (const q of b.questions) {
			const lf = ledgerFault(q.transcript);
			if (lf) add(`Question ${q.number}: the Layer A transcript does not verify: ${lf}.`);
			const of = opLogFault(q.ops);
			if (of) add(`Question ${q.number}: the op log does not verify: ${of}.`);
			for (const o of q.ops) {
				if (!["T0", "T1"].includes(o.transform) || o.actor === "ai_proposal") add(`Question ${q.number}: op ${o.seq} is classed ${o.transform} by ${o.actor}, which an exam never allows.`);
				for (const n of [o.node, o.inverse?.node]) if (n && (n.validation?.status !== "unchecked" || n.validation.checks.length)) add(`Question ${q.number}: op ${o.seq} carries a verdict.`);
			}
			const made = new Set(replayOps(q.ops).map((n) => n.id));
			for (const id of q.withheld.ids) if (!made.has(id)) add(`Question ${q.number}: the withheld object ${id} is not in the op log.`);
			if (new Set(q.withheld.ids).size !== q.withheld.ids.length) add(`Question ${q.number}: a withheld object is listed twice.`);
		}
		const rebuilt = buildBundle({
			session: b.session,
			generatedAt: Date.parse(b.generatedAt),
			questions: b.questions.map((q) => ({
				id: q.id,
				transcript: q.transcript,
				ops: q.ops,
				withheld: q.withheld.ids
			}))
		});
		const { verificationHash: _h, ...fresh } = rebuilt;
		for (const p of differences(body, fresh)) if (!RAW_PATH.test(p) || p === "generatedAt") add(`${p} is not what the records produce.`);
		const paper = rebuilt.paper;
		if (paper.mode !== "scribe" && paper.mode !== "assessment") add("The paper was not run in an exam mode.");
		if (canonical(b.questions.map((q) => q.id)) !== canonical(paper.questions.map((q) => q.id))) add("The questions are not the questions on the paper.");
		if (only(b.session, "start").length !== 1) add("The session log does not have exactly one start.");
		if (only(b.session, "submit").length !== 1) add("The session log does not have exactly one submission.");
		for (const f of sessionFaults(b.session, paper)) add(f);
		for (const e of b.session.filter((x) => x.kind === "submit" || x.kind === "sign_off")) {
			const heads = e.data.heads;
			const when = e.kind === "submit" ? "submission" : "sign-off";
			if (heads.length !== b.questions.length) add(`The heads recorded at ${when} are not for these questions.`);
			for (const m of rebuilt.manifest.questions) {
				const h = heads.find((x) => x.id === m.id);
				const n = paper.questions.find((x) => x.id === m.id)?.number ?? m.id;
				if (!h || h.ledgerHead !== m.ledger.head || h.ledgerCount !== m.ledger.count) add(`Question ${n}: the Layer A transcript is not the one recorded at ${when}.`);
				if (!h || h.opHead !== m.ops.head || h.opCount !== m.ops.count) add(`Question ${n}: the op log is not the one recorded at ${when}.`);
			}
			if (canonical(e.data.withheld) !== canonical(rebuilt.examiner.withheld)) add(`The withheld objects are not those reported at ${when}.`);
		}
	} catch (e) {
		add(`The bundle could not be read (${e.message}).`);
	}
	return {
		ok: !problems.length,
		problems
	};
}

// web/src/core/math/ast.ts
const num$1 = (v) => ({
	k: "num",
	v
});
const sym = (name) => ({
	k: "sym",
	name
});
const neg = (arg) => ({
	k: "neg",
	arg
});
const div = (n, d) => ({
	k: "div",
	num: n,
	den: d
});
const pow = (b, e) => ({
	k: "pow",
	base: b,
	exp: e
});
const fn = (name, arg) => ({
	k: "fn",
	name,
	arg
});
const integral = (body, v = "x") => ({
	k: "int",
	body,
	v
});
const deriv = (body, v = "x") => ({
	k: "deriv",
	body,
	v
});
const eq = (lhs, rhs) => ({
	k: "eq",
	lhs,
	rhs
});
function add(...xs) {
	const args = [];
	for (const x of xs) if (x.k === "add") args.push(...x.args);
	else args.push(x);
	return args.length === 1 ? args[0] : {
		k: "add",
		args
	};
}
function mul(...xs) {
	const args = [];
	for (const x of xs) if (x.k === "mul") args.push(...x.args);
	else args.push(x);
	return args.length === 1 ? args[0] : {
		k: "mul",
		args
	};
}
function children(n) {
	switch (n.k) {
		case "num":
		case "sym": return [];
		case "add":
		case "mul": return n.args;
		case "neg": return [n.arg];
		case "div": return [n.num, n.den];
		case "pow": return [n.base, n.exp];
		case "fn": return [n.arg];
		case "int":
		case "deriv": return [n.body];
		case "eq": return [n.lhs, n.rhs];
	}
}
function mapChildren(n, f) {
	switch (n.k) {
		case "num":
		case "sym": return { ...n };
		case "add": return {
			...n,
			args: n.args.map(f)
		};
		case "mul": return {
			...n,
			args: n.args.map(f)
		};
		case "neg": return {
			...n,
			arg: f(n.arg)
		};
		case "div": return {
			...n,
			num: f(n.num),
			den: f(n.den)
		};
		case "pow": return {
			...n,
			base: f(n.base),
			exp: f(n.exp)
		};
		case "fn": return {
			...n,
			arg: f(n.arg)
		};
		case "int": return {
			...n,
			body: f(n.body)
		};
		case "deriv": return {
			...n,
			body: f(n.body)
		};
		case "eq": return {
			...n,
			lhs: f(n.lhs),
			rhs: f(n.rhs)
		};
	}
}
function assignIds(n, prefix = "t") {
	let counter = 0;
	const walk = (m) => {
		const id = `${prefix}${++counter}`;
		return {
			...mapChildren(m, walk),
			id
		};
	};
	return walk(n);
}
function stripIds(n) {
	const out = mapChildren(n, stripIds);
	delete out.id;
	return out;
}
function equalAst(a, b) {
	if (a.k !== b.k) return false;
	if (a.k === "num") return a.v === b.v;
	if (a.k === "sym") return a.name === b.name;
	if (a.k === "fn" && a.name !== b.name) return false;
	if ((a.k === "int" || a.k === "deriv") && a.v !== b.v) return false;
	const ca = children(a);
	const cb = children(b);
	return ca.length === cb.length && ca.every((c, i) => equalAst(c, cb[i]));
}
function replaceById(n, id, repl) {
	if (n.id === id) return {
		...repl,
		id
	};
	return mapChildren(n, (c) => replaceById(c, id, repl));
}
function freeSymbols(n, acc = /* @__PURE__ */ new Set()) {
	if (n.k === "sym") acc.add(n.name);
	for (const c of children(n)) freeSymbols(c, acc);
	if (n.k === "int" || n.k === "deriv") acc.add(n.v);
	return acc;
}

// web/src/core/math/lexer.ts
const GREEK$1 = [
	"alpha",
	"beta",
	"gamma",
	"delta",
	"epsilon",
	"theta",
	"lambda",
	"mu",
	"pi",
	"rho",
	"sigma",
	"tau",
	"phi",
	"omega"
];
const GREEK_CHARS = {
	"α": "alpha",
	"β": "beta",
	"γ": "gamma",
	"δ": "delta",
	"ε": "epsilon",
	"θ": "theta",
	"λ": "lambda",
	"μ": "mu",
	"π": "pi",
	"ρ": "rho",
	"σ": "sigma",
	"τ": "tau",
	"φ": "phi",
	"ω": "omega"
};
const NUMBER_WORDS$2 = {
	zero: 0,
	one: 1,
	two: 2,
	three: 3,
	four: 4,
	five: 5,
	six: 6,
	seven: 7,
	eight: 8,
	nine: 9,
	ten: 10,
	eleven: 11,
	twelve: 12,
	thirteen: 13,
	fourteen: 14,
	fifteen: 15,
	sixteen: 16,
	seventeen: 17,
	eighteen: 18,
	nineteen: 19,
	twenty: 20,
	thirty: 30,
	forty: 40,
	fifty: 50,
	sixty: 60,
	seventy: 70,
	eighty: 80,
	ninety: 90,
	hundred: 100,
	ek: 1,
	do: 2,
	teen: 3,
	char: 4,
	paanch: 5,
	"ஒன்று": 1,
	"இரண்டு": 2,
	"மூன்று": 3,
	"நான்கு": 4,
	"ஐந்து": 5
};
const RULES = [
	[/அடைப்பு\s*திற|\bopen (?:the )?(?:bracket|brackets|paren|parenthesis)\b|\bbracket open\b|\bkhula kosht?h?ak\b/g, " ( "],
	[/அடைப்பு\s*மூடு|\bclose (?:the )?(?:bracket|brackets|paren|parenthesis)\b|\bbracket close\b|\bband kosht?h?ak\b/g, " ) "],
	[/\b(?:the )?whole squared\b|\ball squared\b/g, " WSQ "],
	[/\b(?:the )?whole cubed\b/g, " WCUBE "],
	[/\b(?:the )?whole (?:divided by|over)\b|\ball over\b/g, " WDIV "],
	[/\bd by d ?([a-z])(?: of)?\b|\bd ?\/ ?d([a-z])\b/g, " DDX_$1$2 "],
	[/\b(?:the )?derivative of\b/g, " DDX_x "],
	[/\b(?:the )?integral of\b|\bintegrate\b|∫/g, " INT "],
	[/\bd ([xyztuvrsw])\b(?=\s*(?:[.,;)]|$|\band\b|\bwhich\b|\bplus\b|\bminus\b|=|\+|-))/g, " DV_$1 "],
	[/\bd([xyztuvrsw])\b/g, " DV_$1 "],
	[/\bsquare root(?: of)?\b|\broot of\b|√/g, " SQRT "],
	[/\bto the power of\b|\bto the power\b|\braised to(?: the power)?(?: of)?\b|\bto the\b|\bpower\b/g, " ^ "],
	[/வர்க்கம்|\bsquared\b|\bsquare\b|\bvarg\b|²/g, " SQ "],
	[/\bcubed\b|\bcube\b|³/g, " CUBE "],
	[/பெருக்கல்|\bmultiplied by\b|\btimes\b|\binto\b|\bguna\b|×|·/g, " * "],
	[/வகுத்தல்|\bdivided by\b|\bover\b|\bbhag\b|÷/g, " / "],
	[/கூட்டல்|\bplus\b|\bjod\b|\bjama\b/g, " + "],
	[/கழித்தல்|\bminus\b|\bghata\b|\bless\b|−|–/g, " - "],
	[/சமம்|\bis equal to\b|\bequal to\b|\bequals\b|\bequal\b|\bis\b|\bbarabar\b|\bhai\b/g, " = "],
	[/\bnatural log(?:arithm)?(?: of)?\b|\bln(?: of)?\b|\blog e(?: of)?\b/g, " FN_ln "],
	[/\blog(?:arithm)?(?: of)?\b/g, " FN_log "],
	[/\bsine(?: of)?\b|\bsin(?: of)?\b/g, " FN_sin "],
	[/\bcosine(?: of)?\b|\bcos(?: of)?\b/g, " FN_cos "],
	[/\btangent(?: of)?\b|\btan(?: of)?\b/g, " FN_tan "],
	[/\b(?:a |one )?half(?: of)?\b|\baadha\b/g, " HALF "],
	[/\bby\b/g, " / "],
	[/\b(?:the|of|then|so|we get|gives|get)\b/g, " "]
];
function normalise(input) {
	let s = ` ${input} `;
	for (const [ch, name] of Object.entries(GREEK_CHARS)) s = s.split(ch).join(` ${name} `);
	s = s.toLowerCase();
	s = s.replace(/[“”"']/g, " ");
	s = s.replace(/[.,;:!?](?=\s|$)/g, " ");
	for (const [re, rep] of RULES) s = s.replace(re, rep);
	return s.replace(/\s+/g, " ").trim();
}
function tokenize$2(input) {
	const norm = normalise(input);
	const out = [];
	for (const m of norm.matchAll(/\d+(?:\.\d+)?|[A-Za-z_][A-Za-z_0-9]*|[஀-௿]+|[()+\-*/^=]|\S/g)) {
		const w = m[0];
		if (/^\d/.test(w)) out.push({
			t: "num",
			v: parseFloat(w)
		});
		else if (w === "(") out.push({ t: "lp" });
		else if (w === ")") out.push({ t: "rp" });
		else if ("+-*/^=".includes(w)) out.push({
			t: "op",
			v: w
		});
		else if (w === "SQ" || w === "sq") out.push({ t: "sq" });
		else if (w === "CUBE" || w === "cube") out.push({ t: "cube" });
		else if (w === "WSQ" || w === "wsq") out.push({ t: "wsq" });
		else if (w === "WCUBE" || w === "wcube") out.push({ t: "wcube" });
		else if (w === "WDIV" || w === "wdiv") out.push({ t: "wdiv" });
		else if (w === "SQRT" || w === "sqrt") out.push({ t: "sqrt" });
		else if (w === "INT" || w === "int") out.push({ t: "int" });
		else if (w === "HALF" || w === "half") out.push({ t: "half" });
		else if (/^(FN|fn)_/.test(w)) out.push({
			t: "fn",
			name: w.slice(3)
		});
		else if (/^(DV|dv)_[a-z]$/.test(w)) out.push({
			t: "dv",
			v: w.slice(3)
		});
		else if (/^(DDX|ddx)_[a-z]$/.test(w)) out.push({
			t: "ddx",
			v: w.slice(4)
		});
		else if (w in NUMBER_WORDS$2) out.push({
			t: "num",
			v: NUMBER_WORDS$2[w]
		});
		else if (GREEK$1.includes(w)) out.push({
			t: "id",
			name: w
		});
		else if (/^[a-z]$/.test(w)) out.push({
			t: "id",
			name: w === "c" ? "C" : w
		});
		else if (w === "ex" || w === "eks") out.push({
			t: "id",
			name: "x"
		});
		else out.push({
			t: "unknown",
			text: w
		});
	}
	return out;
}

// web/src/core/math/parser.ts
const sqrtNode = (arg) => fn("sqrt", arg);
const assignIdsSafe = (n) => assignIds(n);
var ParseError = class extends Error {
	unknown;
	constructor(message, unknown = []) {
		super(message);
		this.unknown = unknown;
	}
};
var Implausible = class extends Error {};
const BP = {
	eq: 1,
	wpost: 5,
	add: 10,
	mul: 20,
	unary: 25,
	pow: 30,
	post: 35
};
const GREEDY_BP = 9;
function startsPrimary(t) {
	if (!t) return false;
	return [
		"num",
		"id",
		"lp",
		"fn",
		"sqrt",
		"int",
		"ddx",
		"half"
	].includes(t.t);
}
function isSimpleAtom(n) {
	if (n.k === "num") return true;
	if (n.k === "sym") return n.name !== "C";
	if (n.k === "neg") return isSimpleAtom(n.arg);
	return false;
}
var Parser$1 = class {
	toks;
	vector;
	pos = 0;
	ci = 0;
	records = [];
	constructor(toks, vector) {
		this.toks = toks;
		this.vector = vector;
	}
	peek(o = 0) {
		return this.toks[this.pos + o];
	}
	next() {
		const t = this.toks[this.pos++];
		if (!t) throw new ParseError("Unexpected end of expression");
		return t;
	}
	scoped(kind, tightBp) {
		const mode = this.vector[this.ci++] ?? "tight";
		if (mode === "tight") {
			const rhs = this.parseExpr(tightBp);
			this.records.push({
				kind,
				mode,
				rhs,
				effective: true
			});
			return rhs;
		}
		const rhs = this.parseExpr(GREEDY_BP);
		if (rhs.k !== "add") {
			this.records.push({
				kind,
				mode,
				rhs,
				effective: false
			});
			return rhs;
		}
		if (!rhs.args.slice(1).every(isSimpleAtom)) throw new Implausible();
		this.records.push({
			kind,
			mode,
			rhs,
			effective: true
		});
		return rhs;
	}
	parseExpr(minBp) {
		let left = this.nud();
		for (;;) {
			const t = this.peek();
			if (!t) break;
			if (t.t === "op") {
				if ((t.v === "=" ? BP.eq : t.v === "+" || t.v === "-" ? BP.add : t.v === "^" ? BP.pow : BP.mul) <= minBp) break;
				this.next();
				if (t.v === "+") left = add(left, this.parseExpr(BP.add));
				else if (t.v === "-") left = add(left, neg(this.parseExpr(BP.add)));
				else if (t.v === "*") left = mul(left, this.parseExpr(BP.mul));
				else if (t.v === "/") left = div(left, this.scoped("div", BP.mul));
				else if (t.v === "^") left = pow(left, this.scoped("pow", BP.pow - 1));
				else left = eq(left, this.parseExpr(BP.eq));
				continue;
			}
			if (t.t === "sq" || t.t === "cube") {
				if (BP.post <= minBp) break;
				this.next();
				left = pow(left, num$1(t.t === "sq" ? 2 : 3));
				continue;
			}
			if (t.t === "wsq" || t.t === "wcube") {
				if (BP.wpost <= minBp) break;
				this.next();
				left = pow(left, num$1(t.t === "wsq" ? 2 : 3));
				continue;
			}
			if (t.t === "wdiv") {
				if (BP.wpost <= minBp) break;
				this.next();
				left = div(left, this.scoped("div", BP.mul));
				continue;
			}
			if (startsPrimary(t)) {
				if (BP.mul <= minBp) break;
				left = mul(left, this.parseExpr(BP.mul));
				continue;
			}
			break;
		}
		return left;
	}
	nud() {
		const t = this.next();
		switch (t.t) {
			case "num": return num$1(t.v);
			case "id": return sym(t.name);
			case "half": return div(num$1(1), num$1(2));
			case "lp": {
				const e = this.parseExpr(0);
				if (this.next().t !== "rp") throw new ParseError("Missing close bracket");
				return e;
			}
			case "op":
				if (t.v === "-") return neg(this.parseExpr(BP.unary));
				if (t.v === "+") return this.parseExpr(BP.unary);
				throw new ParseError(`Unexpected "${t.v}"`);
			case "fn": return fn(t.name, this.parseExpr(BP.pow));
			case "sqrt": return sqrtNode(this.parseExpr(BP.pow));
			case "int": {
				const body = this.parseExpr(BP.eq);
				const d = this.next();
				if (d.t !== "dv") throw new ParseError("An integral needs its \"d x\" at the end");
				return integral(body, d.v);
			}
			case "ddx": return deriv(this.parseExpr(BP.mul), t.v);
			case "unknown": throw new ParseError(`I don't know the word "${t.text}"`, [t.text]);
			default: throw new ParseError("Unexpected symbol in expression");
		}
	}
};
function parseWith(toks, vector) {
	const p = new Parser$1(toks, vector);
	const ast = p.parseExpr(0);
	if (p.pos < toks.length) {
		const t = toks[p.pos];
		if (t.t === "unknown") throw new ParseError(`I don't know the word "${t.text}"`, [t.text]);
		if (t.t === "rp") throw new ParseError("Extra close bracket");
		if (t.t === "dv") throw new ParseError(`"d ${t.v}" without an integral`);
		throw new ParseError("Could not read the whole expression");
	}
	return {
		ast,
		records: p.records
	};
}
function parseMath(text) {
	return assignIdsSafe(parseWith(tokenize$2(text), []).ast);
}
function parseCandidates(text, maxPoints = 4) {
	const toks = tokenize$2(text);
	const unknown = toks.filter((t) => t.t === "unknown").map((t) => t.text);
	if (unknown.length) throw new ParseError(`I don't know the word "${unknown[0]}"`, unknown);
	const base = parseWith(toks, []);
	const points = Math.min(base.records.length, maxPoints);
	const out = [];
	for (let mask = 0; mask < 1 << points; mask++) {
		const vector = [];
		for (let i = 0; i < points; i++) vector.push(mask & 1 << i ? "greedy" : "tight");
		try {
			const r = parseWith(toks, vector);
			if (r.records.some((c) => c.mode === "greedy" && !c.effective)) continue;
			const score = r.records.reduce((s, c) => s * (c.mode === "greedy" ? .45 : .55), 1);
			out.push({
				ast: assignIdsSafe(r.ast),
				score,
				choices: r.records
			});
		} catch (e) {
			if (e instanceof Implausible || e instanceof ParseError) continue;
			throw e;
		}
	}
	out.sort((a, b) => b.score - a.score);
	return out;
}

// web/src/core/math/cas.ts
var Frac = class Frac {
	n;
	d;
	constructor(n, d = 1) {
		if (d === 0) throw new Error("division by zero");
		if (d < 0) {
			n = -n;
			d = -d;
		}
		const g = gcd$1(Math.abs(n), d) || 1;
		this.n = n / g;
		this.d = d / g;
	}
	static of(v) {
		if (Number.isInteger(v)) return new Frac(v, 1);
		const s = String(v);
		const dec = s.includes(".") ? s.split(".")[1].length : 0;
		const scale = 10 ** Math.min(dec, 9);
		return new Frac(Math.round(v * scale), scale);
	}
	add(o) {
		return new Frac(this.n * o.d + o.n * this.d, this.d * o.d);
	}
	mul(o) {
		return new Frac(this.n * o.n, this.d * o.d);
	}
	inv() {
		return new Frac(this.d, this.n);
	}
	neg() {
		return new Frac(-this.n, this.d);
	}
	isZero() {
		return this.n === 0;
	}
	isOne() {
		return this.n === 1 && this.d === 1;
	}
	isInt() {
		return this.d === 1;
	}
	value() {
		return this.n / this.d;
	}
	key() {
		return this.d === 1 ? `${this.n}` : `${this.n}/${this.d}`;
	}
};
function gcd$1(a, b) {
	while (b) [a, b] = [b, a % b];
	return a;
}
var Budget$1 = class {
	ms;
	maxTerms;
	start = Date.now();
	constructor(ms = 2e3, maxTerms = 4e3) {
		this.ms = ms;
		this.maxTerms = maxTerms;
	}
	check(p) {
		if (Date.now() - this.start > this.ms) throw new CheckerTimeout();
		if (p && p.size > this.maxTerms) throw new CheckerTimeout();
	}
};
var CheckerTimeout = class extends Error {
	constructor() {
		super("checker budget exceeded");
	}
};
const atoms = /* @__PURE__ */ new Map();
function termKey(f) {
	return f.map(([a, e]) => `${a}^${e.key()}`).join("·");
}
function mkTerm(coeff, factors) {
	const merged = /* @__PURE__ */ new Map();
	for (const [a, e] of factors) merged.set(a, (merged.get(a) ?? new Frac(0)).add(e));
	return {
		coeff,
		factors: [...merged.entries()].filter(([, e]) => !e.isZero()).sort((x, y) => x[0] < y[0] ? -1 : 1)
	};
}
function addTerm(p, t) {
	if (t.coeff.isZero()) return;
	const k = termKey(t.factors);
	const cur = p.get(k);
	if (!cur) p.set(k, t);
	else {
		const c = cur.coeff.add(t.coeff);
		if (c.isZero()) p.delete(k);
		else p.set(k, {
			coeff: c,
			factors: cur.factors
		});
	}
}
const constPoly = (c) => {
	const p = /* @__PURE__ */ new Map();
	addTerm(p, {
		coeff: c,
		factors: []
	});
	return p;
};
const atomPoly = (key, node) => {
	atoms.set(key, stripIds(node));
	const p = /* @__PURE__ */ new Map();
	addTerm(p, {
		coeff: new Frac(1),
		factors: [[key, new Frac(1)]]
	});
	return p;
};
function polyAdd(a, b) {
	const p = new Map(a);
	for (const t of b.values()) addTerm(p, t);
	return p;
}
function polyScale(a, c) {
	const p = /* @__PURE__ */ new Map();
	for (const t of a.values()) addTerm(p, {
		coeff: t.coeff.mul(c),
		factors: t.factors
	});
	return p;
}
function polyMul(a, b, budget) {
	const p = /* @__PURE__ */ new Map();
	for (const x of a.values()) for (const y of b.values()) addTerm(p, mkTerm(x.coeff.mul(y.coeff), [...x.factors, ...y.factors]));
	budget.check(p);
	return p;
}
function polyKey(p) {
	return [...p.entries()].sort((x, y) => x[0] < y[0] ? -1 : 1).map(([k, t]) => `${t.coeff.key()}*${k}`).join(" + ");
}
function single(p) {
	return p.size === 1 ? [...p.values()][0] : void 0;
}
function asConst(p) {
	if (p.size === 0) return new Frac(0);
	const t = single(p);
	return t && t.factors.length === 0 ? t.coeff : void 0;
}
function canon$1(n, budget = new Budget$1()) {
	budget.check();
	switch (n.k) {
		case "num": return constPoly(Frac.of(n.v));
		case "sym": return atomPoly(`s:${n.name}`, n);
		case "add": return n.args.reduce((acc, a) => polyAdd(acc, canon$1(a, budget)), /* @__PURE__ */ new Map());
		case "neg": return polyScale(canon$1(n.arg, budget), new Frac(-1));
		case "mul": return n.args.reduce((acc, a) => polyMul(acc, canon$1(a, budget), budget), constPoly(new Frac(1)));
		case "div": {
			const d = canon$1(n.den, budget);
			return polyMul(canon$1(n.num, budget), invert(d, n.den), budget);
		}
		case "pow": {
			if (n.base.k === "sym" && n.base.name === "e") {
				const ep = canon$1(n.exp, budget);
				const key = `exp:${polyKey(ep)}`;
				return atomPoly(key, pow(sym("e"), toAstPoly(ep)));
			}
			const ep = canon$1(n.exp, budget);
			const c = asConst(ep);
			const base = canon$1(n.base, budget);
			if (c && c.isInt() && Math.abs(c.n) <= 8) {
				let out = constPoly(new Frac(1));
				const b = c.n >= 0 ? base : invert(base, n.base);
				for (let i = 0; i < Math.abs(c.n); i++) out = polyMul(out, b, budget);
				return out;
			}
			const t = single(base);
			if (c && t && t.coeff.isOne()) return /* @__PURE__ */ new Map([[termKey(t.factors.map(([a, e]) => [a, e.mul(c)])), mkTerm(new Frac(1), t.factors.map(([a, e]) => [a, e.mul(c)]))]]);
			return atomPoly(`pow:${polyKey(base)}^${polyKey(ep)}`, n);
		}
		case "fn": {
			const a = canon$1(n.arg, budget);
			if (n.name === "sqrt") return canon$1(pow(n.arg, div(num$1(1), num$1(2))), budget);
			return atomPoly(`fn:${n.name}(${polyKey(a)})`, fn(n.name, toAstPoly(a)));
		}
		case "int": return atomPoly(`int:${polyKey(canon$1(n.body, budget))}:${n.v}`, integral(toAstPoly(canon$1(n.body, budget)), n.v));
		case "deriv": return canon$1(diff(n.body, n.v), budget);
		case "eq": throw new Error("cannot canonicalise an equation");
	}
}
function invert(p, orig) {
	const t = single(p);
	if (!t) return atomPoly(`inv:${polyKey(p)}`, div(num$1(1), orig));
	if (t.coeff.isZero()) throw new Error("division by zero");
	return /* @__PURE__ */ new Map([[termKey(t.factors.map(([a, e]) => [a, e.neg()])), mkTerm(t.coeff.inv(), t.factors.map(([a, e]) => [a, e.neg()]))]]);
}
function dependsOn(t, v) {
	return t.factors.some(([a]) => a === `s:${v}` || a.includes(`s:${v}`));
}
function degreeIn(t, v) {
	const f = t.factors.find(([a]) => a === `s:${v}`);
	return f ? f[1].value() : 0;
}
function fracNode(c) {
	return c.isInt() ? num$1(c.n) : div(num$1(c.n), num$1(c.d));
}
function factorNode([a, e]) {
	const base = atoms.get(a);
	if (e.isOne()) return base;
	if (e.n < 0) {
		const pos = new Frac(-e.n, e.d);
		return div(num$1(1), pos.isOne() ? base : pow(base, fracNode(pos)));
	}
	return pow(base, fracNode(e));
}
function toAstPoly(p, mainVar = "x") {
	if (p.size === 0) return num$1(0);
	const nodes = [...p.values()].sort((x, y) => {
		const dx = degreeIn(y, mainVar) - degreeIn(x, mainVar);
		if (dx) return dx;
		const ex = Number(dependsOn(y, mainVar)) - Number(dependsOn(x, mainVar));
		if (ex) return ex;
		const fx = y.factors.length - x.factors.length;
		if (fx) return fx;
		return termKey(x.factors) < termKey(y.factors) ? -1 : 1;
	}).map((t) => {
		const negc = t.coeff.n < 0;
		const c = negc ? t.coeff.neg() : t.coeff;
		const rank = (a) => a.startsWith("s:") ? 0 : a.startsWith("int:") ? 2 : a.startsWith("inv:") ? 3 : 1;
		const fs = [...t.factors].sort((x, y) => rank(x[0]) - rank(y[0]) || (x[0] < y[0] ? -1 : 1)).map(factorNode);
		let body;
		if (fs.length === 0) body = fracNode(c);
		else if (c.isOne()) body = mul(...fs);
		else body = mul(fracNode(c), ...fs);
		return negc ? neg(body) : body;
	});
	return add(...nodes);
}
function simplify(n, mainVar = "x") {
	if (n.k === "eq") return {
		k: "eq",
		lhs: simplify(n.lhs, mainVar),
		rhs: simplify(n.rhs, mainVar)
	};
	return toAstPoly(canon$1(n), mainVar);
}
const isConstWrt = (n, v) => !freeSymbols(n).has(v) || n.k === "sym" && n.name !== v;
function diff(n, v = "x") {
	switch (n.k) {
		case "num": return num$1(0);
		case "sym": return num$1(n.name === v ? 1 : 0);
		case "add": return add(...n.args.map((a) => diff(a, v)));
		case "neg": return neg(diff(n.arg, v));
		case "mul": return add(...n.args.map((_, i) => mul(...n.args.map((b, j) => i === j ? diff(b, v) : b))));
		case "div": return div(add(mul(diff(n.num, v), n.den), neg(mul(n.num, diff(n.den, v)))), pow(n.den, num$1(2)));
		case "pow":
			if (n.base.k === "sym" && n.base.name === "e") return mul(n, diff(n.exp, v));
			if (isConstWrt(n.exp, v)) return mul(n.exp, pow(n.base, add(n.exp, num$1(-1))), diff(n.base, v));
			return mul(n, add(mul(diff(n.exp, v), fn("ln", n.base)), div(mul(n.exp, diff(n.base, v)), n.base)));
		case "fn": {
			const u = n.arg;
			const du = diff(u, v);
			switch (n.name) {
				case "sin": return mul(fn("cos", u), du);
				case "cos": return neg(mul(fn("sin", u), du));
				case "tan": return div(du, pow(fn("cos", u), num$1(2)));
				case "ln": return div(du, u);
				case "log": return div(du, mul(u, fn("ln", num$1(10))));
				case "sqrt": return div(du, mul(num$1(2), fn("sqrt", u)));
			}
			break;
		}
		case "int":
			if (n.v === v) return n.body;
			return integral(diff(n.body, v), n.v);
		case "deriv": return diff(diff(n.body, n.v), v);
		case "eq": return {
			k: "eq",
			lhs: diff(n.lhs, v),
			rhs: diff(n.rhs, v)
		};
	}
	throw new Error("cannot differentiate");
}
function hashString(s) {
	let h = 0x811c9dc5;
	for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
	return (h >>> 0) % 1e5 / 1e4 + .5;
}
function evaluate(n, env) {
	switch (n.k) {
		case "num": return n.v;
		case "sym":
			if (n.name in env) return env[n.name];
			if (n.name === "e") return Math.E;
			if (n.name === "pi") return Math.PI;
			return NaN;
		case "add": return n.args.reduce((s, a) => s + evaluate(a, env), 0);
		case "mul": return n.args.reduce((s, a) => s * evaluate(a, env), 1);
		case "neg": return -evaluate(n.arg, env);
		case "div": return evaluate(n.num, env) / evaluate(n.den, env);
		case "pow": return Math.pow(evaluate(n.base, env), evaluate(n.exp, env));
		case "fn": {
			const a = evaluate(n.arg, env);
			return {
				sin: Math.sin,
				cos: Math.cos,
				tan: Math.tan,
				ln: Math.log,
				log: Math.log10,
				sqrt: Math.sqrt
			}[n.name](a);
		}
		case "int": return hashString(toText(stripIds(n))) * (1 + Object.values(env).reduce((s, x) => s + x, 0));
		case "deriv": return evaluate(diff(n.body, n.v), env);
		case "eq": return evaluate(n.lhs, env) - evaluate(n.rhs, env);
	}
}
function mulberry32(seed) {
	return () => {
		seed |= 0;
		seed = seed + 0x6d2b79f5 | 0;
		let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
		t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
		return ((t ^ t >>> 14) >>> 0) / 4294967296;
	};
}
function numericallyEqual(a, b, points = 12, seed = 7) {
	if (a.k === "eq" && b.k === "eq") return numericallyEqual(a.lhs, b.lhs, points, seed) && numericallyEqual(a.rhs, b.rhs, points, seed);
	if (a.k === "eq" !== (b.k === "eq")) return false;
	const vars = [.../* @__PURE__ */ new Set([...freeSymbols(a), ...freeSymbols(b)])].filter((s) => s !== "e" && s !== "pi");
	const rnd = mulberry32(seed);
	let valid = 0;
	for (let i = 0; i < points * 3 && valid < points; i++) {
		const env = {};
		for (const v of vars) env[v] = .3 + rnd() * 2.2;
		const x = evaluate(a, env);
		const y = evaluate(b, env);
		if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
		valid++;
		if (Math.abs(x - y) > 1e-7 * Math.max(1, Math.abs(x), Math.abs(y))) return false;
	}
	return valid >= 5;
}
function equivalent(a, b, budgetMs = 2e3) {
	try {
		if (a.k !== "eq" && b.k !== "eq") {
			const budget = new Budget$1(budgetMs);
			if (polyKey(canon$1(add(a, neg(b)), budget)) === "") return {
				verdict: "verified",
				method: "symbolic"
			};
		}
	} catch (e) {
		if (e instanceof CheckerTimeout) return {
			verdict: "unchecked",
			method: "timeout"
		};
	}
	return numericallyEqual(a, b) ? {
		verdict: "consistent",
		method: "numeric"
	} : {
		verdict: "conflict",
		method: "numeric"
	};
}
function factorOut(expr, factor, mainVar = "x") {
	const f = single(canon$1(factor));
	if (!f || f.factors.length === 0) return void 0;
	const terms = expr.k === "add" ? expr.args : [expr];
	const inner = [];
	const rest = [];
	for (const t of terms) {
		const tp = canon$1(t);
		if (tp.size > 0 && [...tp.values()].every((term) => f.factors.every(([a, e]) => {
			const g = term.factors.find(([b]) => b === a);
			return !!g && g[1].value() >= e.value();
		}))) inner.push(toAstPoly(canon$1(div(t, factor)), mainVar));
		else rest.push(stripIds(t));
	}
	if (!inner.length) return void 0;
	const grouped = mul(stripIds(factor), inner.length === 1 ? inner[0] : add(...inner));
	return rest.length ? add(grouped, ...rest) : grouped;
}

// web/src/core/math/untrusted.ts
const MAX_NODES = 400;
const MAX_DEPTH = 40;
const FNS = [
	"sin",
	"cos",
	"tan",
	"ln",
	"log",
	"sqrt"
];
const FIELDS = {
	num: ["v"],
	sym: ["name"],
	add: ["args"],
	mul: ["args"],
	neg: ["arg"],
	div: ["num", "den"],
	pow: ["base", "exp"],
	fn: ["name", "arg"],
	int: ["body", "v"],
	deriv: ["body", "v"],
	eq: ["lhs", "rhs"]
};
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isName = (x) => typeof x === "string" && (/^[A-Za-z]$/.test(x) || GREEK$1.includes(x));
const isVariable = (x) => isName(x) && x !== "e" && x !== "pi";
const isNumber$1 = (x) => typeof x === "number" && Number.isFinite(x) && Math.abs(x) <= 1e15 && +x.toFixed(6) === x;
function readUntrusted(x) {
	let left = 400;
	const need = (c) => {
		if (!c) throw new TypeError("not a maths tree");
	};
	const read = (n, depth) => {
		need(depth <= 40 && --left >= 0 && !!n && typeof n === "object" && !Array.isArray(n));
		const o = n;
		const fields = typeof o.k === "string" && has(FIELDS, o.k) ? FIELDS[o.k] : void 0;
		need(!!fields && Object.keys(o).length === fields.length + 1 && fields.every((f) => has(o, f)));
		const at = (f) => read(o[f], depth + 1);
		switch (o.k) {
			case "num": {
				need(isNumber$1(o.v));
				const v = o.v;
				return v < 0 ? neg(num$1(-v)) : num$1(Math.abs(v));
			}
			case "sym":
				need(isName(o.name));
				return {
					k: "sym",
					name: o.name
				};
			case "add":
			case "mul": {
				need(Array.isArray(o.args) && o.args.length >= 2);
				const args = o.args.map((a) => read(a, depth + 1));
				return o.k === "add" ? add(...args) : mul(...args);
			}
			case "neg": return neg(at("arg"));
			case "div": return {
				k: "div",
				num: at("num"),
				den: at("den")
			};
			case "pow": return {
				k: "pow",
				base: at("base"),
				exp: at("exp")
			};
			case "fn":
				need(FNS.includes(o.name));
				return {
					k: "fn",
					name: o.name,
					arg: at("arg")
				};
			case "int":
			case "deriv":
				need(isVariable(o.v));
				return {
					k: o.k,
					body: at("body"),
					v: o.v
				};
			default:
				need(depth === 1);
				return {
					k: "eq",
					lhs: at("lhs"),
					rhs: at("rhs")
				};
		}
	};
	try {
		return read(x, 1);
	} catch {
		return;
	}
}

// web/src/core/edit.ts
const NUM_WORDS = {
	one: 1,
	two: 2,
	three: 3,
	four: 4,
	five: 5,
	six: 6,
	seven: 7,
	eight: 8,
	nine: 9,
	ten: 10,
	eleven: 11,
	twelve: 12,
	thirteen: 13,
	fourteen: 14,
	fifteen: 15,
	sixteen: 16,
	seventeen: 17,
	eighteen: 18,
	nineteen: 19,
	twenty: 20
};
const ORDINALS$1 = [
	"first",
	"second",
	"third",
	"fourth",
	"fifth",
	"sixth",
	"seventh",
	"eighth",
	"ninth",
	"tenth"
];
const ORDINAL_RE = `${ORDINALS$1.join("|")}|\\d+(?:st|nd|rd|th)`;
const toInt = (s) => s ? NUM_WORDS[s.toLowerCase()] ?? parseInt(s, 10) : NaN;
const ordinalOf = (s) => {
	const i = ORDINALS$1.indexOf(s.toLowerCase());
	return i < 0 ? parseInt(s, 10) : i + 1;
};
const ordinalWord = (n) => ORDINALS$1[n - 1] ?? `${n}th`;
const normaliseCommand = (t) => t.trim().replace(/[.?!]+$/, "");
const PREFIX = /^scribe(?:\s*[,:.;!]\s*|\s+|$)/i;
function stripPrefix(text) {
	const t = text.trim();
	return {
		prefixed: PREFIX.test(t),
		body: t.replace(PREFIX, "")
	};
}
const entryBody = (e) => e.kind === "dictation" ? e.text : stripPrefix(e.text).body;
const bareWords = (t) => t.toLowerCase().replace(/’/g, "'").replace(/[.,!?;:]+/g, " ").replace(/\s+/g, " ").trim();
const isYes = (t) => /^(?:yes|yeah|yep|yes please|yes confirm|yes delete(?: it| them| everything)?|confirm|okay|ok)$/.test(bareWords(t));
const isNo = (t) => /^(?:no|nope|no thanks|no thank you|no cancel|cancel|cancel (?:it|that)|don't|do not|no don't|don't delete(?: it| them)?|stop)$/.test(bareWords(t));
const isChoiceAnswer = (t) => /^(?:the )?(?:first|second|one|two|1|2|option (?:one|two|1|2))(?: (?:one|option|reading|meaning))?(?: please)?$/.test(bareWords(t));
const answerIndex = (text) => /(second|two|2)/i.test(text) ? 1 : 0;
function choiceNumber(t) {
	const m = bareWords(t).match(new RegExp(`^(?:the )?(?:option |number )?(${ORDINAL_RE}|\\w+)(?: (?:one|option))?(?: please)?$`));
	if (!m) return void 0;
	const n = ORDINALS$1.includes(m[1]) || /^\d+(?:st|nd|rd|th)?$/.test(m[1]) ? ordinalOf(m[1]) : NUM_WORDS[m[1]] ?? NaN;
	return Number.isFinite(n) ? n : void 0;
}
function parseUndo(t) {
	const m = normaliseCommand(t).match(/^(undo|redo)(?:\s+(.+))?$/i);
	if (!m) return void 0;
	const rest = bareWords(m[2] ?? "").replace(/^(?:the )?last\b ?/, "").replace(/ ?\b(?:changes?|edits?|actions?|things?|ones?|times|steps?)$/, "");
	const count = !rest ? 1 : /^(?:that|it|this)$/.test(rest) ? 1 : rest === "twice" ? 2 : /^\d+$/.test(rest) ? parseInt(rest, 10) : NUM_WORDS[rest] ?? NaN;
	return {
		redo: /^redo$/i.test(m[1]),
		count: count >= 1 ? count : NaN
	};
}
const COUNTED = "step|equation|line|answer|question|paragraph|heading";
function parseRef(ref) {
	const r = (ref ?? "").toLowerCase().trim().replace(/^my\s+/, "the ");
	if (!r || /^(it|that|this|this one|that one)$/.test(r)) return void 0;
	const m = r.match(new RegExp(`^(${COUNTED})\\s+(?:number\\s+)?(\\w+)$`));
	if (m) return { names: [`${m[1] === "line" ? "step" : m[1]} ${toInt(m[2])}`] };
	const o = r.match(new RegExp(`^(?:the\\s+)?(${ORDINAL_RE})\\s+(.+)$`));
	if (o) {
		const n = ordinalOf(o[1]);
		if (new RegExp(`^(?:${COUNTED})$`).test(o[2])) return { names: [`${o[2] === "line" ? "step" : o[2]} ${n}`] };
		return {
			names: [o[2], `the ${o[2]}`],
			nth: n
		};
	}
	return { names: [r, r.startsWith("the ") ? r : `the ${r}`] };
}
const refNames = (ref) => parseRef(ref)?.names;
const PART = `(?:(${ORDINAL_RE})\\s+)?(denominator|numerator|exponent|power)`;
function parsePartEdit(t) {
	const m = t.match(new RegExp(`^(?:in (.+?),?\\s+)?change the ${PART}(?: of (.+?))? to (.+)$`, "i"));
	return m ? {
		ref: m[4] ?? m[1],
		role: m[3].toLowerCase(),
		nth: m[2] ? ordinalOf(m[2]) : void 0,
		text: m[5]
	} : void 0;
}
function parsePartRef(t) {
	const m = t.match(new RegExp(`^the ${PART}(?: of (.+))?$`, "i"));
	return m ? {
		ref: m[3],
		role: m[2].toLowerCase(),
		nth: m[1] ? ordinalOf(m[1]) : void 0
	} : void 0;
}
function partChoice(t, role) {
	const p = parsePartRef(normaliseCommand(t).replace(/^(?!the )/i, "the "));
	return p ? p.role === role ? p.nth : void 0 : choiceNumber(t);
}
function partsOf(expr, role) {
	const out = [];
	const walk = (n) => {
		if (n.k === "div" && role === "denominator") out.push(n.den);
		if (n.k === "div" && role === "numerator") out.push(n.num);
		if (n.k === "pow" && (role === "exponent" || role === "power")) out.push(n.exp);
		children(n).forEach(walk);
	};
	walk(assignIds(expr));
	return out;
}
function pickPart(expr, p) {
	const all = partsOf(expr, p.role);
	if (p.nth !== void 0) return all[p.nth - 1] ?? (all.length ? all : void 0);
	return all.length > 1 ? all : all[0];
}
function applyPartEdit(expr, e) {
	const sub = pickPart(expr, e);
	if (!sub) return void 0;
	if (Array.isArray(sub)) return { parts: sub };
	const replacement = stripIds(parseMath(e.text));
	return {
		next: stripIds(replaceById(assignIds(expr), sub.id, replacement)),
		replacement,
		subId: sub.id
	};
}

// web/src/core/reading.ts
const MAX_WORDS = 1e3;
const MAX_READINGS = 3;
function distinctReadings(candidates) {
	const list = Array.isArray(candidates) ? candidates : [];
	const kept = [];
	let invalid = Math.max(0, list.length - 3);
	let same = 0;
	for (const c of list.slice(0, 3)) {
		const ast = readUntrusted(c?.ast);
		if (!ast) invalid++;
		else if (kept.some((k) => equalAst(k, ast) || sameMeaning(k, ast))) same++;
		else kept.push(ast);
	}
	const levels = [
		(a) => speak(a),
		(a) => speak(a, "detailed"),
		(a) => `${speak(a, "structural")} ${speak(a, "detailed")}`
	];
	let labels = [];
	for (const level of levels) {
		labels = kept.map(level);
		if (new Set(labels.map(bareWords)).size === labels.length) break;
	}
	return {
		readings: kept.map((ast, i) => ({
			ast,
			label: labels[i]
		})),
		invalid,
		same
	};
}
function sameMeaning(a, b) {
	try {
		return numericallyEqual(a, b);
	} catch {
		return false;
	}
}
function readingChoice(body) {
	const t = bareWords(body).replace(/^(?:use|choose|pick|take) /, "").replace(/ reading$/, "");
	if (isNo(t) || /^(?:none|neither)(?: of (?:these|them|those))?$/.test(t)) return 0;
	return choiceNumber(t);
}
function parseAskClaude(t) {
	const m = t.match(/^ask claude(?: to read(?: (.+?))?)?(?: again)?$/i);
	return m ? { ref: (m[1] ?? "this").replace(/^(?:this|that) (?:sentence|line|text|one)$/i, "this") } : void 0;
}

// web/src/core/engine.ts
const VERDICT_WORD$1 = {
	verified: "Verified",
	consistent: "Consistent",
	unchecked: "Not checked",
	conflict: "Conflict",
	invalid: "Invalid"
};
const isReadOnlyCommand = (t) => /^(read( .*)?|what (has )?changed|(go|jump|move|take me) to .*|go into .*|(next|previous)( .*)?|where am i|status|what['’]?s left to review|what is left to review|review)$/i.test(normaliseCommand(t));
var Engine = class {
	store = new AirStore("practice");
	pendingConfirm;
	inFlight;
	offered;
	readingCount = 0;
	readingService = "the SCRIBE service on this computer";
	pendingChoice;
	lastDiff;
	subject;
	setSubject(m) {
		this.store.requireUnlocked("Changing the subject");
		if (m !== this.subject) this.dropReading();
		this.subject = m;
		this.dropPending();
		for (const p of m.validatorPrefix) this.store.registerValidator(p, m.validator);
		for (const [type, rule] of Object.entries(m.grounding ?? {})) this.store.registerGrounding(type, rule);
	}
	lock(lock) {
		this.store.attachLock(lock);
		for (const k of ["store", "subject"]) Object.defineProperty(this, k, {
			value: this[k],
			writable: false,
			configurable: false,
			enumerable: true
		});
	}
	guarded(text, meta, run) {
		const why = this.store.closedReason();
		if (!why) return this.store.admit(() => this.tracked(run));
		this.store.refuseWords({
			text,
			...meta
		});
		return {
			ok: false,
			say: `${why} Your words were kept in the session record as a refused attempt. They are not part of your answer.`,
			politeness: "assertive",
			kind: "error",
			code: "session_closed"
		};
	}
	tracked(run) {
		const before = this.store.all();
		const head = this.store.headSeq();
		let r = run();
		if (this.offered && !this.stillFor(this.offered)) r = {
			...r,
			say: `${r.say} ${this.dropReading()}`
		};
		if (this.store.headSeq() !== head && this.store.lastChange) this.lastDiff = {
			before,
			after: this.store.all(),
			change: this.store.lastChange
		};
		if (this.pendingConfirm && this.pendingConfirm.head === void 0) this.pendingConfirm.head = this.store.headSeq();
		return r;
	}
	dropPending() {
		const asked = this.pendingConfirm;
		this.pendingConfirm = void 0;
		this.pendingChoice = void 0;
		return !asked ? "" : asked.claude ? "Nothing was sent to Claude. " : "Delete cancelled. ";
	}
	stillFor(r) {
		return can(this.mode, "content_proposals") && !this.store.locked && this.store.version === r.version && this.subject === r.subject && this.unreadWords(r.node) === r.words;
	}
	unreadWords(id) {
		const n = this.store.get(id);
		return n && this.subject?.reading?.words(n);
	}
	canAskClaude(node) {
		return can(this.mode, "content_proposals") && !this.store.locked && this.unreadWords(node.id) !== void 0;
	}
	get reading() {
		const c = this.pendingConfirm;
		if (c?.claude && c.head === this.store.headSeq() && can(this.mode, "content_proposals")) return {
			node: c.claude.node,
			state: "confirm"
		};
		if (this.inFlight) return this.stillFor(this.inFlight) ? {
			node: this.inFlight.node,
			state: "waiting"
		} : void 0;
		const o = this.offered;
		return o && this.stillFor(o) ? {
			node: o.node,
			state: "choose",
			readings: o.readings,
			model: o.model
		} : void 0;
	}
	get readingInFlight() {
		return this.inFlight?.id;
	}
	dropReading() {
		const said = this.inFlight ? "What Claude reads is no longer wanted and will be thrown away." : this.offered ? "Claude’s readings were put away." : "";
		this.inFlight = void 0;
		this.offered = void 0;
		return said;
	}
	askClaude(ref) {
		if (this.store.locked) this.store.requireUnlocked("Asking Claude to read your words");
		requireCap(this.mode, "content_proposals", "Asking Claude to read your words");
		const no = (say) => ({
			ok: false,
			say,
			politeness: "polite",
			kind: "error"
		});
		const reader = this.subject?.reading;
		if (!reader) return no("Claude can only be asked to read maths, in the maths demo.");
		if (this.inFlight && !this.stillFor(this.inFlight)) this.inFlight = void 0;
		if (this.inFlight) return no("Claude is already reading something. Say cancel to stop waiting.");
		const q = this.pendingQuestionNode();
		if (q) return no(`Answer the open question about ${this.handleOf(q)} first.`);
		const unread = this.store.all().filter((n) => reader.words(n) !== void 0);
		if (!unread.length) return no("There are no unread words here. Claude is only asked about words SCRIBE kept as typed.");
		return this.withNode(ref, (node) => {
			const words = reader.words(node);
			const name = this.handleOf(node);
			if (words === void 0) return no(`SCRIBE read ${name} itself. Claude is only asked about words kept as typed: ${listWords$1(unread.slice(0, 6).map((n) => this.handleOf(n)), "or")}.`);
			if (words.length > 1e3) return no(`${cap$5(name)} is longer than ${MAX_WORDS} characters, so it was not sent.`);
			this.offered = void 0;
			const at = {
				node: node.id,
				words,
				version: this.store.version,
				subject: this.subject
			};
			const say = `This sends the words “${words}” to ${this.readingService}, and from there over the internet to Anthropic, whose AI, Claude, suggests how to read them. Nothing else you wrote is sent. Say yes to send, or no.`;
			this.pendingConfirm = {
				say,
				claude: { node: node.id },
				run: () => {
					requireCap(this.mode, "content_proposals", "Asking Claude to read your words");
					if (!this.stillFor(at)) return this.staleReading("nothing was sent");
					this.inFlight = {
						...at,
						id: ++this.readingCount,
						text: words
					};
					return {
						ok: true,
						say: "Asking Claude. Your words stay as typed while it reads. Say cancel to stop waiting.",
						politeness: "polite",
						kind: "command",
						askClaude: {
							id: this.inFlight.id,
							text: words
						}
					};
				}
			};
			return {
				ok: true,
				say,
				politeness: "assertive",
				kind: "confirm"
			};
		});
	}
	staleReading(so) {
		return {
			ok: false,
			say: `The document or the mode changed since you asked, so ${so}. Ask again if you still want it.`,
			politeness: "assertive",
			kind: "error",
			code: "stale_base"
		};
	}
	finishReading(id, out) {
		const asked = this.inFlight;
		if (asked?.id !== id) return void 0;
		this.inFlight = void 0;
		if (!this.stillFor(asked)) return this.staleReading("what Claude read was thrown away and nothing was changed");
		const kept = "Your words are kept as typed.";
		if (!out.ok) return {
			ok: false,
			say: `${out.message} ${kept}`,
			politeness: "assertive",
			kind: "error"
		};
		const { readings, invalid, same } = distinctReadings(out.candidates);
		if (!readings.length) return {
			ok: false,
			say: `Claude gave no reading that SCRIBE can use. ${kept}`,
			politeness: "assertive",
			kind: "error",
			code: "unparseable"
		};
		const bad = invalid + (Number.isInteger(out.dropped) && out.dropped > 0 ? Math.min(out.dropped, 99) : 0);
		const left = `${bad ? ` ${bad} more did not pass SCRIBE’s checks.` : ""}${same ? ` ${same} more meant the same.` : ""}`;
		const list = readings.map((r, i) => `${cap$5(ordinalWord(i + 1))}: ${r.label}.`).join(" ");
		const how = readings.length > 1 ? `Say ${listWords$1(readings.map((_, i) => ordinalWord(i + 1)), "or")} to use one, or none` : "Say first to use it, or none";
		const say = `Claude, an AI, suggests ${readings.length === 1 ? "one reading" : `${readings.length} readings`} of “${asked.words}”. ${list}${left} ${how} to keep your words as typed. Nothing was changed.`;
		this.offered = {
			node: asked.node,
			words: asked.words,
			version: asked.version,
			subject: asked.subject,
			readings,
			say,
			model: out.model
		};
		return {
			ok: true,
			say,
			politeness: "assertive",
			kind: "question"
		};
	}
	answerReading(body, answered) {
		const o = this.offered;
		const k = o && this.stillFor(o) ? readingChoice(body) : void 0;
		if (!o || k === void 0) return void 0;
		const answer = answered();
		if (k < 0 || k > o.readings.length) return {
			ok: false,
			say: `There ${o.readings.length === 1 ? "is only one reading" : `are only ${o.readings.length} readings`}. ${o.say}`,
			politeness: "assertive",
			kind: "question",
			code: "ambiguous_reference"
		};
		this.offered = void 0;
		if (k === 0) return {
			ok: true,
			say: "Okay. None was used. Your words are kept as typed.",
			politeness: "polite",
			kind: "answer"
		};
		try {
			requireCap(this.mode, "content_proposals", "Using an AI reading");
			const specs = this.subject.reading.ops(this.store.get(o.node), o.readings[k - 1], {
				answer,
				index: k,
				of: o.readings.length,
				model: o.model
			}, this.store);
			const change = this.store.apply(specs, "use an AI reading");
			const made = this.store.get(change.nodes[0]);
			return {
				ok: true,
				say: `${this.describe(made)} Say undo to go back to your words as typed.`,
				politeness: "polite",
				kind: "answer",
				change
			};
		} catch (e) {
			return this.fail(e);
		}
	}
	get mode() {
		return this.store.mode;
	}
	setMode(mode) {
		const changed = mode !== this.store.mode;
		const touched = this.store.lastTouched;
		let dropped = "";
		try {
			this.store.setMode(mode);
		} catch (e) {
			if (!(e instanceof PolicyError)) throw e;
			return this.fail(e);
		}
		if (changed) {
			const specs = this.subject?.onModeChange?.(this.store) ?? [];
			if (specs.length) try {
				this.store.apply(specs, "recompile for mode", { skipUndo: true });
			} catch (e) {
				if (!(e instanceof PolicyError)) throw e;
			}
			this.dropPending();
			dropped = this.dropReading();
			this.store.lastChange = void 0;
			this.store.lastTouched = touched && this.store.get(touched) ? touched : void 0;
		}
		const say = mode === "practice" ? "Practice mode. Checking and questions are on." : `${mode === "scribe" ? "Scribe" : "Assessment"} mode. Notation checks only. No feedback, no tutoring, nothing is submitted automatically.`;
		return {
			ok: true,
			say: dropped ? `${say} ${dropped}` : say,
			politeness: dropped ? "assertive" : "polite",
			kind: "command"
		};
	}
	handle(text, opts = {}) {
		if (!text.trim()) return {
			ok: false,
			say: "Nothing to add.",
			politeness: "polite",
			kind: "error"
		};
		const { prefixed, body } = stripPrefix(text);
		const isCommand = !!opts.asCommand || prefixed;
		if (isCommand && isReadOnlyCommand(body) && this.store.closedReason()) return this.commandNow(body);
		return this.guarded(text, {
			channel: isCommand ? "command" : "dictation",
			layer: opts.layer,
			source: opts.source
		}, () => this.route(text, body, isCommand, opts));
	}
	route(text, body, isCommand, opts) {
		const pendingQ = this.pendingQuestionNode();
		const answered = () => this.store.ledger.append(text, {
			kind: "answer",
			layer: opts.layer,
			source: opts.source
		});
		const { pendingConfirm, pendingChoice } = this;
		if (pendingConfirm && (isYes(body) || isNo(body))) {
			answered();
			this.dropPending();
			const { claude } = pendingConfirm;
			if (isNo(body)) return {
				ok: true,
				say: claude ? "Okay. Nothing was sent to Claude." : "Cancelled. Nothing was deleted.",
				politeness: "polite",
				kind: "command"
			};
			if (pendingConfirm.head !== void 0 && pendingConfirm.head !== this.store.headSeq()) {
				if (claude) return this.staleReading("nothing was sent");
				return {
					ok: false,
					say: "The document changed since you were asked, so nothing was deleted. Say the command again.",
					politeness: "assertive",
					kind: "error",
					code: "stale_base"
				};
			}
			try {
				return pendingConfirm.run();
			} catch (e) {
				return this.fail(e);
			}
		}
		if (pendingChoice) {
			const go = pendingChoice(body);
			if (go || isNo(body)) {
				const entry = answered();
				this.dropPending();
				if (!go) return {
					ok: true,
					say: "Okay. Nothing was changed.",
					politeness: "polite",
					kind: "command"
				};
				try {
					return go(entry);
				} catch (e) {
					return this.fail(e);
				}
			}
		}
		const note = this.dropPending();
		const picked = this.answerReading(body, answered);
		if (picked) return note ? {
			...picked,
			say: note + picked.say
		} : picked;
		if (this.inFlight && isNo(body)) {
			answered();
			this.dropReading();
			return {
				ok: true,
				say: `${note}Okay. Claude’s answer will be thrown away if it comes. The words had already been sent.`,
				politeness: "polite",
				kind: "command"
			};
		}
		const r = this.routeOn(text, body, isCommand, pendingQ, opts);
		return note ? {
			...r,
			say: note + r.say
		} : r;
	}
	routeOn(text, body, isCommand, pendingQ, opts) {
		if (pendingQ && isChoiceAnswer(body)) {
			const entry = this.store.ledger.append(text, {
				kind: "answer",
				layer: opts.layer,
				source: opts.source
			});
			return this.answer(pendingQ, entryBody(entry), entry.seq);
		}
		if (isCommand) {
			const entry = this.store.ledger.append(text, {
				kind: "command",
				layer: opts.layer,
				source: opts.source
			});
			if (body) return this.command(entryBody(entry));
			return {
				ok: false,
				say: "I heard “Scribe” and no command. Say, for example, “Scribe, where am I”.",
				politeness: "polite",
				kind: "error",
				code: "unparseable"
			};
		}
		return this.dictate(text, opts.layer, opts.source);
	}
	dictate(text, layer = "L1", source = "keyboard text") {
		return this.guarded(text, {
			channel: "dictation",
			layer,
			source
		}, () => this.dictateNow(text, layer, source));
	}
	dictateNow(text, layer, source) {
		if (!this.subject) return {
			ok: false,
			say: "Choose a demo first.",
			politeness: "polite",
			kind: "error"
		};
		const entry = this.store.ledger.append(text, {
			kind: "dictation",
			layer,
			source
		});
		try {
			const specs = this.subject.compile(text, entry, this.store);
			if (!specs.length) return {
				ok: true,
				say: "Saved to the transcript. Nothing new to format.",
				politeness: "polite",
				kind: "dictation"
			};
			const change = this.store.apply(specs, "dictation");
			const custom = this.subject.afterDictation?.(change, this);
			if (custom) return custom;
			const q = this.pendingQuestionNode();
			if (q) {
				const question = q.validation.checks.find((c) => c.question)?.question ?? "Which did you mean?";
				return {
					ok: true,
					say: change.nodes.includes(q.id) ? question : `${this.savedSummary(change)} Still waiting for your answer about ${this.handleOf(q)}: ${question}`,
					politeness: "assertive",
					kind: "question",
					change
				};
			}
			return {
				ok: true,
				say: this.savedSummary(change),
				politeness: "polite",
				kind: "dictation",
				change
			};
		} catch (e) {
			return this.fail(e);
		}
	}
	savedSummary(change) {
		const nodes = change.nodes.map((id) => this.store.get(id)).filter(Boolean);
		const counts = {};
		for (const n of nodes) counts[n.validation.status] = (counts[n.validation.status] ?? 0) + 1;
		const review = this.reviewQueue().length;
		const parts = Object.entries(counts).map(([k, v]) => `${v} ${VERDICT_WORD$1[k].toLowerCase()}`);
		const extra = this.subject?.summary?.(this.store);
		return `Saved. ${nodes.length} object${nodes.length === 1 ? "" : "s"}: ${parts.join(", ")}.${review ? ` ${review} item${review === 1 ? "" : "s"} to review.` : ""}${extra ? ` ${extra}` : ""}`;
	}
	fail(e) {
		if (e instanceof PolicyError) return {
			ok: false,
			say: e.message,
			politeness: "assertive",
			kind: "error",
			code: e.code
		};
		if (e instanceof ParseError) return {
			ok: false,
			say: `I couldn't read that: ${e.message}.`,
			politeness: "assertive",
			kind: "error",
			code: "unparseable"
		};
		return {
			ok: false,
			say: e.message ?? "Something went wrong.",
			politeness: "assertive",
			kind: "error"
		};
	}
	pendingQuestionNode() {
		return this.store.all().find((n) => n.validation.checks.some((c) => c.question && c.checker.startsWith("ambiguity")));
	}
	reviewQueue() {
		return this.store.all().filter((n) => n.amber || n.validation.status === "conflict" || n.validation.checks.some((c) => c.question));
	}
	resolve(ref) {
		const found = this.find(ref);
		return found.length === 1 ? found[0] : void 0;
	}
	find(ref) {
		const r = parseRef(ref);
		if (!r) {
			const n = this.store.lastTouched ? this.store.get(this.store.lastTouched) : void 0;
			return n ? [n] : [];
		}
		const all = this.store.all();
		let hits = all.filter((n) => r.names.some((x) => n.spoken_names.includes(x)));
		if (!hits.length && r.nth === void 0) {
			const whole = (ref ?? "").toLowerCase().trim();
			hits = all.filter((n) => n.spoken_names.includes(whole));
		}
		if (r.nth !== void 0) return hits[r.nth - 1] ? [hits[r.nth - 1]] : hits;
		if (hits.length > 1 && r.names.includes("the final answer") && hits.every((n) => JSON.stringify(n.derived_from) === JSON.stringify(hits[0].derived_from))) return hits.slice(-1);
		return hits;
	}
	handleOf(n) {
		const name = n.spoken_names[0] ?? n.type;
		const same = this.store.all().filter((x) => x.spoken_names.includes(name));
		return same.length > 1 ? `the ${ordinalWord(same.findIndex((x) => x.id === n.id) + 1)} ${name.replace(/^the /, "")}` : name;
	}
	chosen(nodes, body) {
		const words = normaliseCommand(body);
		const named = this.find(words).filter((n) => parseRef(words) && nodes.some((x) => x.id === n.id));
		if (named.length === 1) return named[0];
		const k = choiceNumber(body);
		return k === void 0 ? void 0 : nodes[k - 1];
	}
	offer(nodes, run) {
		this.pendingChoice = (body) => {
			const node = this.chosen(nodes, body);
			return node && (() => run(this.store.get(node.id) ?? node));
		};
	}
	ask(ref, hits, run) {
		const all = this.store.all();
		const err = (say) => ({
			ok: false,
			say,
			politeness: "assertive",
			kind: "error",
			code: "ambiguous_reference"
		});
		if (!all.length) return err("The document is empty, so there is nothing to refer to.");
		if (hits.length > 1) {
			if (run) this.offer(hits, run);
			const list = hits.slice(0, 6).map((n, i) => `${ordinalWord(i + 1)}, ${this.handleOf(n)}: ${this.describe(n, "structural", false)}`);
			return err(`“${ref}” could mean ${hits.length} objects. Which do you mean? ${list.join(" ")} Say, for example, “${this.handleOf(hits[0])}”.`);
		}
		const top = all.filter((n) => n.parent === null);
		const names = `${listWords$1(top.slice(0, 10).map((n) => this.handleOf(n)), "or")}${top.length > 10 ? `, or one of ${top.length - 10} more` : ""}`;
		if (!parseRef(ref)) {
			if (run) this.offer(top, run);
			return err(`“${ref?.trim() || "It"}” does not refer to anything now. Which do you mean: ${names}?`);
		}
		return err(`I can't find ${ref}. Which do you mean: ${names}? Say the command again with that name.`);
	}
	withNode(ref, run) {
		const hits = this.find(ref);
		return hits.length === 1 ? run(hits[0]) : this.ask(ref, hits, run);
	}
	describe(node, level = "brief", withVerdict = true) {
		if (this.store.withheld(node.id)) return `${cap$5(node.spoken_names[0] ?? "This object")} is withheld in ${this.mode} mode, because it does not map to your own words.`;
		const base = this.subject?.describe(node, level, this.store) ?? node.type;
		if (!withVerdict) return base;
		const v = node.validation;
		const conflict = v.checks.find((c) => c.verdict === "conflict");
		if (conflict) return `${base} Conflict: ${conflict.detail}`;
		return `${base} ${VERDICT_WORD$1[v.status]}.`;
	}
	answer(node, text, seq) {
		return this.guarded(text, { channel: "answer" }, () => this.answerNow(node, text, seq));
	}
	answerNow(node, text, seq) {
		const p = node.payload;
		if (!p.pending) return {
			ok: false,
			say: "There is no open question.",
			politeness: "polite",
			kind: "error"
		};
		const chosen = p.pending.readings[answerIndex(text)];
		const next = {
			...node.payload,
			expr: chosen.ast,
			pending: void 0
		};
		const source = {
			...node.source,
			utterances: [...node.source.utterances, {
				id: seq,
				span: [0, (this.store.ledger.get(seq)?.text ?? text).length]
			}]
		};
		const change = this.store.apply([{
			kind: "replace_subtree",
			target: node.id,
			after: next,
			transform: "T0",
			actor: "student",
			label: `clarified: ${chosen.label}`
		}, {
			kind: "set_attr",
			target: node.id,
			attr: "source",
			after: source,
			transform: "T0",
			actor: "student",
			label: "record answer as source"
		}], `clarified: ${chosen.label}`);
		const n = this.store.get(node.id);
		const next1 = this.pendingQuestionNode();
		const more = next1 ? ` Next question, about ${this.handleOf(next1)}: ${next1.validation.checks.find((c) => c.question).question}` : "";
		return {
			ok: true,
			say: `Got it: ${chosen.label}. ${this.describe(n)}${this.refreshedText(change)}${more}`,
			politeness: more ? "assertive" : "polite",
			kind: more ? "question" : "answer",
			change
		};
	}
	citeCommand(node, entries) {
		const source = {
			...node.source,
			utterances: [...node.source.utterances, ...entries.map((e) => ({
				id: e.seq,
				span: [0, e.text.length]
			}))]
		};
		return {
			kind: "set_attr",
			target: node.id,
			attr: "source",
			after: source,
			transform: "T0",
			actor: "student",
			label: "record command as source"
		};
	}
	command(text) {
		if (isReadOnlyCommand(text) && this.store.closedReason()) return this.commandNow(text);
		return this.guarded(text, { channel: "command" }, () => this.commandNow(text));
	}
	commandNow(text) {
		const r = this.commandRun(text);
		return r.code === "ambiguous_reference" ? {
			...r,
			politeness: "assertive"
		} : r;
	}
	undoStep(t) {
		const u = parseUndo(t);
		if (!u) return void 0;
		const word = u.redo ? "redo" : "undo";
		const no = (say, code) => ({
			ok: false,
			say,
			politeness: "polite",
			kind: "error",
			code
		});
		if (Number.isNaN(u.count)) return no(`I did not understand how many changes to ${word} in “${t}”, so nothing was changed. Say “${word}”, or “${word} the last three”.`, "unparseable");
		const have = u.redo ? this.store.redoDepth() : this.store.undoDepth();
		if (!have) return no(`Nothing to ${word}.`);
		const change = u.redo ? this.store.redo(u.count) : this.store.undo(u.count);
		const done = u.redo ? "Redone" : "Undone";
		const label = u.count > have ? `${done} all ${have} change${have === 1 ? "" : "s"} there ${have === 1 ? "was" : "were"}: fewer than you asked for.` : u.count > 1 ? `${done} ${u.count} changes.` : `${done}.`;
		return {
			redo: u.redo,
			label,
			change
		};
	}
	commandRun(text) {
		const t = normaliseCommand(text);
		const entries = this.store.ledger.all();
		const entry = entries[entries.length - 1];
		try {
			const claude = parseAskClaude(t);
			if (claude) return this.askClaude(claude.ref);
			if (this.offered && /^(?:read|repeat) (?:the |these )?(?:readings|choices|options)(?: again)?$/i.test(t)) return {
				ok: true,
				say: this.offered.say,
				politeness: "assertive",
				kind: "question"
			};
			const sub = this.subject?.command?.(t, this);
			if (sub) return sub;
			let m;
			const before = this.store.all();
			const u = this.undoStep(t);
			if (u && "ok" in u) return u;
			if (u) return {
				ok: true,
				say: `${u.label} ${this.diffText(before, this.store.all(), u.change)}`,
				politeness: "polite",
				kind: "command",
				change: u.change
			};
			if (/^where am i$/i.test(t)) return {
				ok: true,
				say: this.whereAmI(),
				politeness: "polite",
				kind: "command"
			};
			if (/^(status|what'?s left to review|what is left to review|review)$/i.test(t)) {
				const q = this.reviewQueue();
				return {
					ok: true,
					say: q.length ? `${q.length} item${q.length === 1 ? "" : "s"} to review: ${q.map((n) => n.spoken_names[0]).join(", ")}.` : "Nothing to review.",
					politeness: "polite",
					kind: "command"
				};
			}
			if (/^(?:read (?:back )?)?what (?:has )?changed(?: in detail| briefly| slowly| structurally)?$/i.test(t)) return {
				ok: true,
				say: this.readWhatChanged(),
				politeness: "polite",
				kind: "command"
			};
			if ((m = t.match(/^(?:go|jump|move|take me) to (.+)$/i)) && /^(?:the )?(?:start|beginning|top|first object|end|bottom|last object)$/i.test(m[1])) return this.goAlong(/start|beginning|top|first/i.test(m[1]) ? "first" : "last");
			if (m = t.match(/^(?:go to |read )?(?:the )?(next|previous)(?: (one|object|item|block|step|equation|paragraph|heading))?$/i)) return this.goAlong(m[1].toLowerCase(), m[2]);
			if (m = t.match(/^(?:(?:go|jump|move|take me) to|go into) (.+)$/i)) {
				const part = parsePartRef(m[1]);
				return part ? this.readPart(part, "brief") : this.readNode(m[1], "brief");
			}
			if (m = t.match(/^read(?: back)?(?: (.+?))??(?: (slowly|in detail|detailed|structurally|structure|briefly))?$/i)) {
				const level = !m[2] ? "brief" : /detail|slow/i.test(m[2]) ? "detailed" : /struct/i.test(m[2]) ? "structural" : "brief";
				const what = (m[1] ?? "").trim();
				if (!what || /^(everything|all|my answer|the answer|the whole answer|the document)$/i.test(what)) {
					const nodes = this.store.all().filter((n) => n.parent === null);
					if (!nodes.length) return {
						ok: true,
						say: "The document is empty.",
						politeness: "polite",
						kind: "command"
					};
					return {
						ok: true,
						say: nodes.map((n) => this.describe(n, level)).join(" "),
						politeness: "polite",
						kind: "command"
					};
				}
				const part = parsePartRef(what);
				return part ? this.readPart(part, level) : this.readNode(what, level);
			}
			if (m = t.match(/^(?:check|explain)(?: (.+))?$/i) ?? t.match(/^why is (.+?) flagged$/i) ?? t.match(/^is (.+?) (?:right|correct|wrong|okay|ok)$/i)) {
				requireCap(this.mode, "consistency_feedback", "Checking your answer");
				const what = m[1] ?? "";
				if (!what || /^why is (this|it|that) flagged$/i.test(t) || /^(everything|all|(my|the) (answer|work|whole answer)s?)$/i.test(what)) {
					const flagged = this.store.all().filter((n) => n.validation.status === "conflict" || n.validation.status === "invalid");
					if (!flagged.length) {
						const verified = this.store.all().filter((n) => n.validation.status === "verified").length;
						return {
							ok: true,
							say: `No conflicts found. ${verified} object${verified === 1 ? " is" : "s are"} verified by a deterministic checker.`,
							politeness: "polite",
							kind: "command"
						};
					}
					return {
						ok: true,
						say: flagged.map((n) => this.describe(n)).join(" "),
						politeness: "assertive",
						kind: "command"
					};
				}
				return this.withNode(what, (n) => ({
					ok: true,
					say: `${cap$5(this.handleOf(n))}: ${VERDICT_WORD$1[n.validation.status]}. ${n.validation.checks.map((c) => c.detail).join(" ") || "No checker applies."}`,
					politeness: n.validation.status === "conflict" || n.validation.status === "invalid" ? "assertive" : "polite",
					kind: "command"
				}));
			}
			if (/^(?:ask me (?:about (?:this|it|that|my answer)|a question)|test me|(?:start (?:the |an )?)?oral defen[cs]e|defend my answer)$/i.test(t)) {
				requireCap(this.mode, "oral_defence", "Oral defence");
				return {
					ok: false,
					say: "I have no question planned for this answer. Oral defence is built for the physics demo only.",
					politeness: "polite",
					kind: "error"
				};
			}
			const edit = parsePartEdit(t);
			if (edit) {
				const editNode = (node, nth = edit.nth, words = [entry]) => {
					const name = this.handleOf(node);
					const expr = this.subject?.getExpr?.(node);
					if (!expr) return {
						ok: false,
						say: `${cap$5(name)} has no expression to edit.`,
						politeness: "polite",
						kind: "error"
					};
					const role = edit.role;
					const done = applyPartEdit(expr, {
						...edit,
						nth
					});
					if (!done) return {
						ok: false,
						say: `${cap$5(name)} has no ${role}.`,
						politeness: "polite",
						kind: "error",
						code: "ambiguous_reference"
					};
					if ("parts" in done) {
						if (words.length === 1) this.pendingChoice = (body) => {
							const k = partChoice(body, role);
							return k !== void 0 && done.parts[k - 1] ? (answer) => editNode(this.store.get(node.id) ?? node, k, [entry, answer]) : void 0;
						};
						return this.askPart(name, role, done.parts);
					}
					const { next, replacement } = done;
					const change = this.store.apply([{
						kind: "replace_subtree",
						target: node.id,
						path: done.subId,
						after: this.subject.setExpr(node, next),
						transform: "T0",
						actor: "student",
						label: `${role} of ${node.spoken_names[0]} → ${toPlain(replacement)}`
					}, this.citeCommand(node, words)], `change ${role}`);
					const n = this.store.get(node.id);
					return {
						ok: true,
						say: `${cap$5(name)}: ${nth === void 0 ? role : `the ${ordinalWord(nth)} ${role}`} is now ${speak(replacement)}. ${this.describe(n)}${this.refreshedText(change)}`,
						politeness: "polite",
						kind: "command",
						change
					};
				};
				return this.withNode(edit.ref, (node) => editNode(node));
			}
			if (m = t.match(/^(?:in (.+?),?\s+)?(?:take (.+?) common|factor out (.+?))(?: in (.+))?$/i)) {
				requireCap(this.mode, "algebra_rewrite", "Rewriting algebra for you");
				const factorText = m[2] ?? m[3];
				return this.withNode(m[1] ?? m[4] ?? "the final answer", (node) => {
					const name = this.handleOf(node);
					const expr = this.subject?.getExpr?.(node);
					if (!expr) return {
						ok: false,
						say: `${cap$5(name)} has no expression.`,
						politeness: "polite",
						kind: "error"
					};
					const factor = stripIds(parseMath(factorText));
					const next = factorOut(stripIds(expr), factor);
					if (!next) return {
						ok: false,
						say: `${toPlain(factor)} is not a common factor of ${name}.`,
						politeness: "polite",
						kind: "error"
					};
					const eqv = equivalent(stripIds(expr), next);
					if (eqv.verdict === "conflict") return {
						ok: false,
						say: "That rewrite would change the value, so I did not apply it.",
						politeness: "assertive",
						kind: "error"
					};
					const change = this.store.apply([{
						kind: "replace_subtree",
						target: node.id,
						after: this.subject.setExpr(node, next),
						transform: "T1",
						actor: "student",
						label: `take ${toPlain(factor)} common`
					}, this.citeCommand(node, [entry])], `take ${toPlain(factor)} common`);
					const word = eqv.verdict === "verified" ? "Verified equivalent" : "Equivalent at every probed point (numeric, not a proof)";
					return {
						ok: true,
						say: `${cap$5(name)} is now ${speak(next)}. ${word} to what you had.${this.refreshedText(change)}`,
						politeness: "polite",
						kind: "command",
						change
					};
				});
			}
			if (m = t.match(/^delete (.+)$/i)) {
				const what = m[1];
				const remove = (targets) => {
					const names = targets.filter((n) => n.parent === null || targets.length === 1).map((n) => this.handleOf(n));
					const specs = targets.map((n) => ({
						kind: "delete",
						target: n.id,
						transform: "T0",
						actor: "student",
						label: `delete ${n.spoken_names[0]}`
					}));
					const change = this.store.apply(specs, `delete ${what}`);
					const k = targets.length;
					return {
						ok: true,
						say: `Deleted ${k} object${k === 1 ? "" : "s"}: ${names.length > 8 ? `${listWords$1(names.slice(0, 8))}, and more` : listWords$1(names)}. Say undo to bring ${k === 1 ? "it" : "them"} back.${this.refreshedText(change)}`,
						politeness: "polite",
						kind: "command",
						change
					};
				};
				if (!/^(everything|all|the whole answer)$/i.test(what)) return this.withNode(what, (n) => remove([n]));
				const targets = this.store.all();
				if (!targets.length) return this.ask(what, []);
				if (targets.length === 1) return remove(targets);
				this.pendingConfirm = {
					say: `This deletes ${targets.length} objects. Say yes to confirm.`,
					run: () => remove(targets)
				};
				return {
					ok: true,
					say: this.pendingConfirm.say,
					politeness: "assertive",
					kind: "confirm"
				};
			}
			if (/^(okay|ok)$/i.test(t)) return {
				ok: true,
				say: "Okay. Nothing was waiting for an answer.",
				politeness: "polite",
				kind: "command"
			};
			if (isYes(t) || isNo(t)) return {
				ok: false,
				say: `Nothing is waiting for a ${isYes(t) ? "yes" : "no"}.`,
				politeness: "polite",
				kind: "error"
			};
			return {
				ok: false,
				say: `I didn't understand the command "${t}". Your words are kept in the transcript, and nothing was changed. Try "read my answer", "undo", or "where am I".`,
				politeness: "polite",
				kind: "error",
				code: "unparseable"
			};
		} catch (e) {
			return this.fail(e);
		}
	}
	readNode(ref, level) {
		return this.withNode(ref, (node) => {
			this.store.lastTouched = node.id;
			return {
				ok: true,
				say: this.describe(node, level),
				politeness: "polite",
				kind: "command"
			};
		});
	}
	readPart(p, level) {
		return this.withNode(p.ref, (node) => {
			if (this.store.withheld(node.id)) return {
				ok: true,
				say: this.describe(node),
				politeness: "polite",
				kind: "command"
			};
			const name = this.handleOf(node);
			const expr = this.subject?.getExpr?.(node);
			const part = expr && pickPart(expr, p);
			if (!part) return {
				ok: false,
				say: `${cap$5(name)} has no ${p.role}.`,
				politeness: "polite",
				kind: "error",
				code: "ambiguous_reference"
			};
			if (Array.isArray(part)) {
				this.pendingChoice = (body) => {
					const k = partChoice(body, p.role);
					return k !== void 0 && part[k - 1] ? () => this.readPart({
						...p,
						ref: name,
						nth: k
					}, level) : void 0;
				};
				return this.askPart(name, p.role, part);
			}
			this.store.lastTouched = node.id;
			return {
				ok: true,
				say: `${cap$5(name)}, the ${p.role}: ${speak(part, level)}.`,
				politeness: "polite",
				kind: "command"
			};
		});
	}
	askPart(name, role, parts) {
		const list = parts.slice(0, 6).map((p, i) => `the ${ordinalWord(i + 1)} ${role} is ${speak(p)}`);
		return {
			ok: false,
			say: `${cap$5(name)} has ${parts.length} of those: ${list.join("; ")}. Which do you mean? Say, for example, “the first” or “the first ${role} of ${name}”. Nothing was changed.`,
			politeness: "assertive",
			kind: "error",
			code: "ambiguous_reference"
		};
	}
	goAlong(way, noun) {
		const kind = noun && !/^(one|object|item|block)$/i.test(noun) ? noun.toLowerCase() : void 0;
		const top = this.store.all().filter((n) => n.parent === null);
		const list = kind ? top.filter((n) => n.spoken_names.some((x) => new RegExp(`^${kind} \\d+$`).test(x))) : top;
		if (!list.length) return {
			ok: false,
			say: top.length ? `There is no ${kind} in this answer.` : "The document is empty.",
			politeness: "polite",
			kind: "error"
		};
		let cur = this.store.lastTouched ? this.store.get(this.store.lastTouched) : void 0;
		while (cur?.parent) cur = this.store.get(cur.parent);
		const here = cur?.order;
		const target = way === "first" ? list[0] : way === "last" ? list[list.length - 1] : way === "next" ? here === void 0 ? list[0] : list.find((n) => n.order > here) : here === void 0 ? list[list.length - 1] : [...list].reverse().find((n) => n.order < here);
		if (!target) return {
			ok: false,
			say: `That is the ${way === "next" ? "last" : "first"} ${kind ?? "object"}. You are on ${this.handleOf(cur)}.`,
			politeness: "polite",
			kind: "error"
		};
		this.store.lastTouched = target.id;
		return {
			ok: true,
			say: this.describe(target),
			politeness: "polite",
			kind: "command"
		};
	}
	refreshedText(ch, also = []) {
		const ids = [.../* @__PURE__ */ new Set([...also, ...ch.refreshed])].filter((id) => this.store.get(id) && (also.includes(id) || !ch.nodes.includes(id)));
		return ids.length ? ` Refreshed: ${listWords$1(ids.map((id) => this.handleOf(this.store.get(id))))}.` : "";
	}
	diffText(before, after, ch) {
		const old = new Map(before.map((n) => [n.id, n]));
		const now = new Map(after.map((n) => [n.id, n]));
		const d = this.subject?.diff?.(before, after);
		const covers = new Set(d?.covers ?? []);
		const parts = d?.say ? [d.say] : [];
		const added = [];
		const derived = [];
		for (const n of after) {
			const o = old.get(n.id);
			if (covers.has(n.id) || o && canonical(o.payload) === canonical(n.payload)) continue;
			if (!o) added.push(n);
			else if (n.role?.startsWith("projection.")) derived.push(n.id);
			else parts.push(`${cap$5(this.handleOf(n))} now reads: ${this.describe(this.store.get(n.id) ?? n)}`);
		}
		if (added.length > 4) parts.push(`Added ${added.length} objects: ${listWords$1(added.map((n) => n.spoken_names[0] ?? n.type))}.`);
		else for (const n of added) parts.push(`Added: ${this.describe(this.store.get(n.id) ?? n)}`);
		const gone = before.filter((n) => !now.has(n.id) && !covers.has(n.id)).map((n) => n.spoken_names[0] ?? n.type);
		if (gone.length) parts.push(`${cap$5(listWords$1(gone))} ${gone.length === 1 ? "is" : "are"} gone.`);
		if (!parts.length && !derived.length) parts.push("The answer reads as it did.");
		const spoken = {
			...ch,
			nodes: after.filter((n) => {
				const o = old.get(n.id);
				return !o || canonical(o.payload) !== canonical(n.payload);
			}).map((n) => n.id)
		};
		return `${parts.join(" ")}${this.refreshedText(spoken, derived)}`.trim();
	}
	readWhatChanged() {
		const ch = this.store.lastChange;
		if (!ch) return "Nothing has changed yet.";
		const d = this.lastDiff;
		return d && d.change.group === ch.group ? this.diffText(d.before, d.after, {
			...ch,
			refreshed: d.change.refreshed
		}) : this.readChange(ch);
	}
	readChange(ch) {
		const changed = ch.nodes.map((id) => this.store.get(id)).filter(Boolean);
		const parts = changed.map((n) => `${cap$5(n.spoken_names[0] ?? n.type)} now reads: ${this.describe(n)}`);
		if (!changed.length) return "The change removed those objects.";
		return parts.join(" ") + this.refreshedText(ch);
	}
	whereAmI() {
		const n = this.store.lastTouched ? this.store.get(this.store.lastTouched) : void 0;
		const q = this.reviewQueue().length;
		const all = this.store.all();
		const open = this.pendingQuestionNode()?.validation.checks.find((c) => c.question)?.question;
		const here = n ? `You are on ${this.handleOf(n)}.` : all.length ? "You are not on any object." : "The document is empty.";
		return `${cap$5(this.mode)} mode. ${here} ${all.length} objects. ${q ? `${q} to review.` : "Nothing to review."}${open ? ` SCRIBE is waiting for your answer: ${open}` : ""}`;
	}
};
function listWords$1(xs, word = "and") {
	return xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} ${word} ${xs[xs.length - 1]}`;
}
function cap$5(s) {
	return s.charAt(0).toUpperCase() + s.slice(1);
}

// web/src/core/math/ambiguity.ts
function restWords(terms) {
	return terms.map((t) => t.k === "neg" ? `minus ${speak(t.arg)}` : `plus ${speak(t)}`).join(" ");
}
function describe(kind, rec, greedy) {
	const rhs = rec.rhs;
	if (greedy && rhs.k === "add") return kind === "div" ? `divided by the whole of ${speak(rhs)}` : `to the power of the whole of ${speak(rhs)}`;
	return "";
}
function firstDifference(a, b) {
	const n = Math.max(a.choices.length, b.choices.length);
	for (let i = 0; i < n; i++) if (a.choices[i]?.mode !== b.choices[i]?.mode) return i;
	return -1;
}
function analyse(text) {
	const cands = parseCandidates(text);
	const distinct = [];
	for (const c of cands) if (!distinct.some((d) => numericallyEqual(d.ast, c.ast))) distinct.push(c);
	const readings = distinct.slice(0, 3).map((c) => ({
		ast: c.ast,
		score: c.score,
		label: speak(c.ast)
	}));
	if (distinct.length < 2) return {
		readings,
		material: false
	};
	const [a, b] = distinct;
	const i = firstDifference(a, b);
	const greedyCand = a.choices[i]?.mode === "greedy" ? a : b;
	const tightCand = greedyCand === a ? b : a;
	const rec = greedyCand.choices[i];
	if (!rec || rec.rhs.k !== "add") return {
		readings,
		material: true,
		question: `Did you mean ${readings[0].label}, or ${readings[1].label}?`
	};
	const first = rec.rhs.args[0];
	const rest = rec.rhs.args.slice(1);
	const optGreedy = describe(rec.kind, rec, true);
	const optTight = rec.kind === "div" ? `divided by ${speak(first)} and then ${restWords(rest)}` : `to the power ${speak(first)} and then ${restWords(rest)}`;
	const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
	const question = `${cap(optGreedy)}, or ${optTight}?`;
	return {
		readings: [{
			ast: greedyCand.ast,
			score: greedyCand.score,
			label: optGreedy
		}, {
			ast: tightCand.ast,
			score: tightCand.score,
			label: optTight
		}],
		material: true,
		question
	};
}

// web/src/demos/maths.ts
const RE = {
	integrate: /^integrate (.+)$/i,
	parts: /^by parts,?\s*u (?:equals|is|=) (.+?),\s*(?:and )?dv (?:equals|is|=) (.+)$/i,
	duv: /^(?:so |then )?du (?:is|equals|=) (.+?),? and v (?:is|equals|=) (.+)$/i,
	integralIs: /^(?:so |hence |therefore )?the integral (?:is|equals|=) (.+?)(?:,\s*which is (.+))?$/i,
	whichIs: /^(?:which is|this is|that is|so it is|equals|=) (.+)$/i
};
function stripDx(s) {
	const m = s.trim().match(/^(.*?)\s*d\s?([xyzt])$/i);
	return m ? {
		body: m[1].trim(),
		v: m[2].toLowerCase()
	} : {
		body: s.trim(),
		v: "x"
	};
}
function splitSentences$1(text) {
	const out = [];
	for (const m of text.matchAll(/[^.?!]+[.?!]?/g)) {
		const raw = m[0];
		const s = raw.replace(/[.?!]\s*$/, "").trim();
		if (!s) continue;
		const start = (m.index ?? 0) + raw.indexOf(s.charAt(0));
		out.push({
			s,
			start,
			end: start + s.length
		});
	}
	return out;
}
function compileMaths(text, entry, store) {
	const specs = [];
	const src = (start, end) => ({
		utterances: [{
			id: entry.seq,
			span: [start, end]
		}],
		transform: "T1"
	});
	let problem = store.all().find((n) => n.type === "math.problem");
	let parts;
	const highest = (noun) => Math.max(0, ...store.all().flatMap((n) => n.spoken_names).map((x) => Number(x.match(new RegExp(`^${noun} (\\d+)$`))?.[1] ?? 0)));
	let stepNo = highest("step");
	const push = (node) => specs.push({
		kind: "insert",
		target: node.id,
		node,
		transform: node.source.transform,
		actor: "student",
		label: `dictate ${node.role ?? node.type}`
	});
	const names = (n, extra = []) => [`step ${n}`, ...extra];
	for (const { s, start, end } of splitSentences$1(text)) {
		let m;
		try {
			if (m = s.match(RE.integrate)) {
				const { body, v } = stripDx(m[1]);
				const expr = integral(stripIds(parseMath(body)), v);
				stepNo += 1;
				problem = makeNode({
					type: "math.problem",
					role: "derivation.problem",
					payload: {
						kind: "problem",
						expr
					},
					spoken_names: names(stepNo, ["the problem", "the question"]),
					source: src(start, end)
				}, store);
				push(problem);
				continue;
			}
			if (m = s.match(RE.parts)) {
				const dv = stripDx(m[2]);
				stepNo += 1;
				parts = makeNode({
					type: "math.parts",
					role: "derivation.step",
					payload: {
						kind: "parts",
						u: stripIds(parseMath(m[1])),
						dv: stripIds(parseMath(dv.body))
					},
					derived_from: problem ? [problem.id] : [],
					spoken_names: names(stepNo, ["the parts", "by parts"]),
					source: src(start, end)
				}, store);
				push(parts);
				continue;
			}
			if ((m = s.match(RE.duv)) && parts) {
				const du = stripDx(m[1]);
				parts.payload.du = du.body ? stripIds(parseMath(du.body)) : num$1(1);
				parts.payload.v = stripIds(parseMath(m[2]));
				parts.source.utterances[0].span[1] = end;
				parts.original = JSON.parse(JSON.stringify(parts.payload));
				continue;
			}
			if (m = s.match(RE.integralIs)) {
				stepNo += 1;
				push(makeNode({
					type: "math.step",
					role: "derivation.step",
					payload: {
						kind: "step",
						lhs: problem ? problem.payload.expr : void 0,
						rhs: stripIds(parseMath(m[1]))
					},
					derived_from: problem ? [problem.id] : [],
					spoken_names: names(stepNo),
					source: src(start, start + s.indexOf(m[1]) + m[1].length)
				}, store));
				if (m[2]) {
					stepNo += 1;
					const off = start + s.lastIndexOf(m[2]);
					push(makeNode({
						type: "math.step",
						role: "derivation.step",
						payload: {
							kind: "step",
							rhs: stripIds(parseMath(m[2]))
						},
						derived_from: problem ? [problem.id] : [],
						spoken_names: names(stepNo),
						source: src(off, off + m[2].length)
					}, store));
				}
				continue;
			}
			if ((m = s.match(RE.whichIs)) && problem) {
				stepNo += 1;
				push(makeNode({
					type: "math.step",
					role: "derivation.step",
					payload: {
						kind: "step",
						rhs: stripIds(parseMath(m[1]))
					},
					derived_from: [problem.id],
					spoken_names: names(stepNo),
					source: src(start, end)
				}, store));
				continue;
			}
			const a = analyse(s);
			const eqCount = highest("equation") + specs.filter((x) => x.node?.type === "math.equation").length + 1;
			const payload = {
				kind: "equation",
				expr: stripIds(a.readings[0].ast)
			};
			if (a.material && a.question) payload.pending = {
				question: a.question,
				readings: a.readings.slice(0, 2).map((r) => ({
					ast: stripIds(r.ast),
					label: r.label
				}))
			};
			push(makeNode({
				type: "math.equation",
				payload,
				spoken_names: [`equation ${eqCount}`],
				confidence: {
					parse: a.readings[0].score,
					alternatives: a.readings.slice(1).map((r) => r.label)
				},
				source: src(start, end)
			}, store));
		} catch (e) {
			const reason = e instanceof ParseError ? e.message : "Could not read this as maths";
			push(makeNode({
				type: "text.raw",
				payload: {
					kind: "raw",
					text: s,
					reason
				},
				amber: true,
				spoken_names: ["the unread text"],
				source: {
					utterances: [{
						id: entry.seq,
						span: [start, end]
					}],
					transform: "T0"
				}
			}, store));
		}
	}
	const lastStep = [...specs].reverse().find((x) => x.node?.type === "math.step");
	if (lastStep?.node) lastStep.node.spoken_names.push("the final answer", "the answer");
	return specs;
}
const NOTATION_ONLY$4 = (mode) => ({
	checker: "notation.wellformed@1",
	verdict: "unchecked",
	detail: `Notation is well-formed. Content checks are off in ${mode} mode.`
});
function integrandOf(node, store) {
	const expr = (node.derived_from.map((id) => store.get(id)).find((n) => n?.type === "math.problem")?.payload)?.expr;
	return expr && expr.k === "int" ? expr.body : void 0;
}
function worst$4(checks) {
	const rank = [
		"invalid",
		"conflict",
		"unchecked",
		"consistent",
		"verified"
	];
	return checks.reduce((w, c) => rank.indexOf(c.verdict) < rank.indexOf(w) ? c.verdict : w, "verified");
}
function validateMath(node, store) {
	const p = node.payload;
	if (p.kind === "raw") return {
		status: "unchecked",
		checks: [{
			checker: "parser@1",
			verdict: "unchecked",
			detail: `Kept as typed: ${p.reason}. Added to the review queue.`
		}]
	};
	if (p.kind === "equation" && p.pending) return {
		status: "unchecked",
		checks: [{
			checker: "ambiguity@1",
			verdict: "unchecked",
			detail: "Waiting for your answer.",
			question: p.pending.question
		}]
	};
	if (!can(store.mode, "consistency_feedback")) return {
		status: "unchecked",
		checks: [NOTATION_ONLY$4(store.mode)]
	};
	const checks = [];
	const f = integrandOf(node, store);
	if (p.kind === "problem") {
		checks.push({
			checker: "notation.wellformed@1",
			verdict: "unchecked",
			detail: "Given problem. Notation is well-formed."
		});
		return {
			status: "unchecked",
			checks
		};
	}
	if (p.kind === "parts") {
		if (p.du && p.v) {
			const r1 = equivalent(simplify(diff(p.u)), p.du);
			checks.push({
				checker: "cas.du=u′dx@1",
				verdict: r1.verdict === "verified" ? "verified" : r1.verdict,
				detail: r1.verdict === "verified" ? `du = ${toPlain(p.du)} dx matches d/dx(${toPlain(p.u)}).` : `d/dx(${toPlain(p.u)}) is ${toPlain(simplify(diff(p.u)))}, but du was given as ${toPlain(p.du)} dx.`,
				where: [node.id]
			});
			const r2 = equivalent(simplify(diff(p.v)), p.dv);
			checks.push({
				checker: "cas.v′=dv@1",
				verdict: r2.verdict,
				detail: r2.verdict === "verified" ? `v = ${toPlain(p.v)} differentiates to ${toPlain(p.dv)}.` : `The derivative of v = ${toPlain(p.v)} is ${toPlain(simplify(diff(p.v)))}, not ${toPlain(p.dv)}.`,
				where: [node.id]
			});
		}
		if (f) {
			const r3 = equivalent({
				k: "mul",
				args: [p.u, p.dv]
			}, f);
			checks.push({
				checker: "cas.u·dv=integrand@1",
				verdict: r3.verdict,
				detail: r3.verdict === "verified" ? "u · dv reproduces the integrand." : `u · dv is ${toPlain(simplify({
					k: "mul",
					args: [p.u, p.dv]
				}))}, not the integrand ${toPlain(f)}.`,
				where: [node.id, ...node.derived_from]
			});
		}
		return {
			status: checks.length ? worst$4(checks) : "unchecked",
			checks
		};
	}
	if (p.kind === "step") {
		if (!f) return {
			status: "unchecked",
			checks: [{
				checker: "cas@1",
				verdict: "unchecked",
				detail: "No integrand to compare with."
			}]
		};
		const d = simplify(diff(p.rhs));
		const r = equivalent(d, f);
		if (r.verdict === "verified") checks.push({
			checker: "cas.derivative=integrand@1",
			verdict: "verified",
			detail: `Differentiating this result gives ${toPlain(f)}, the integrand.`
		});
		else if (r.verdict === "unchecked") checks.push({
			checker: "cas.derivative=integrand@1",
			verdict: "unchecked",
			detail: "Unchecked (timeout)."
		});
		else if (r.verdict === "consistent") checks.push({
			checker: "cas.derivative=integrand@1",
			verdict: "consistent",
			detail: "Matches the integrand at every probed point (numeric check, not a proof)."
		});
		else {
			const problemName = store.get(node.derived_from[0])?.spoken_names[0] ?? "the problem";
			checks.push({
				checker: "cas.derivative=integrand@1",
				verdict: "conflict",
				detail: `The derivative of this result is ${toPlain(d)}, not ${toPlain(f)}.`,
				where: [node.id, ...node.derived_from],
				question: `This step and ${problemName} disagree. Which do you mean: is the integrand ${toPlain(f)}, or should this step change?`
			});
		}
		return {
			status: worst$4(checks),
			checks
		};
	}
	if (p.kind === "equation" && p.ai) return {
		status: "unchecked",
		checks: [{
			checker: "ai-reading@1",
			verdict: "unchecked",
			detail: `Read by ${p.ai.by}, an AI, from “${p.ai.words}”, and picked by you (reading ${p.ai.picked} of ${p.ai.of}). Nothing has checked that this is what you said.`
		}]
	};
	return {
		status: "unchecked",
		checks: [{
			checker: "notation.wellformed@1",
			verdict: "unchecked",
			detail: "Notation is well-formed. No checker applies to a standalone equation."
		}]
	};
}
function mathExprOf(node) {
	const p = node.payload;
	switch (p.kind) {
		case "problem": return p.expr;
		case "step": return p.rhs;
		case "equation": return p.expr;
		default: return;
	}
}
function setMathExpr(p, expr) {
	if (p.kind === "step") return {
		...p,
		rhs: expr
	};
	if (p.kind === "equation" || p.kind === "problem") return {
		...p,
		expr
	};
	return p;
}

// web/src/demos/mathsGrounding.ts
const NAMES$3 = [
	/^step \d+$/,
	/^equation \d+$/,
	/^the (problem|question|parts|final answer|answer|unread text)$/,
	/^by parts$/
];
function recompile(entry, seed) {
	const scratch = new AirStore("practice");
	if (seed) {
		const p = makeNode({
			type: "math.problem",
			payload: {
				kind: "problem",
				expr: seed
			}
		}, scratch);
		scratch.apply([{
			kind: "insert",
			target: p.id,
			node: p,
			transform: "T0",
			actor: "student"
		}], "seed");
	}
	return clone$4(compileMaths(entry.text, entry, scratch).map((s) => s.node));
}
function problemsInScope(ctx, before) {
	const out = [];
	for (const e of ctx.entries()) {
		if (e.kind !== "dictation" || e.seq >= before || !/integrate/i.test(e.text)) continue;
		for (const n of recompile(e)) if (n.payload.kind === "problem") out.push(n.payload.expr);
	}
	for (const n of ctx.nodes()) {
		if (n.type !== "math.problem") continue;
		const r = replay$2(n, ctx, []);
		if (typeof r !== "string") out.push(r.payload.expr);
	}
	return out;
}
function replay$2(node, ctx, seeds, want) {
	const [first, ...edits] = node.source.utterances;
	const entry = ctx.entry(first.id);
	if (entry.kind !== "dictation") return "its first source is not a dictation";
	let why = "its content is not what the cited words compile to";
	for (const seed of [void 0, ...seeds]) {
		const base = recompile(entry, seed).find((n) => n.type === node.type && canonical(n.source.utterances) === canonical([first]));
		if (!base) continue;
		if (base.payload.kind === "raw" && base.payload.text !== entry.text.slice(first.span[0], first.span[1])) continue;
		let payload = base.payload;
		let last = first.id;
		let fault;
		let asked;
		for (const ref of edits) {
			const e = ctx.entry(ref.id);
			if (ref.id <= last || ref.span[0] !== 0 || ref.span[1] !== e.text.length) fault = "its edits are not cited whole and in order";
			last = ref.id;
			if (fault) break;
			if (asked) {
				const nth = e.kind === "answer" ? partChoice(entryBody(e), asked.role) : void 0;
				const done = nth === void 0 ? void 0 : applyPartEdit(mathExprOf({
					...node,
					payload
				}), {
					...asked,
					nth
				});
				if (!done || "parts" in done) fault = "it cites an edit that does not say which part it changes";
				else payload = setMathExpr(payload, done.next);
				asked = void 0;
			} else if (e.kind === "answer") {
				const pending = payload.pending;
				if (!pending) fault = "it cites an answer to a question that was not open";
				else payload = {
					...payload,
					expr: pending.readings[answerIndex(entryBody(e))].ast,
					pending: void 0
				};
			} else if (e.kind === "command") {
				const edit = parsePartEdit(normaliseCommand(entryBody(e)));
				const expr = mathExprOf({
					...node,
					payload
				});
				const names = edit && refNames(edit.ref);
				const done = edit && expr ? applyPartEdit(expr, edit) : void 0;
				if (!done) fault = "it cites a command that is not a replayable notation edit";
				else if (names && !names.some((n) => node.spoken_names.includes(n))) fault = "it cites a command addressed to another object";
				else if ("parts" in done) asked = edit;
				else payload = setMathExpr(payload, done.next);
			} else fault = "it cites a second dictation";
			if (fault) break;
		}
		if (!fault && asked) fault = "it cites an edit that does not say which part it changes";
		if (fault) {
			why = fault;
			continue;
		}
		const out = {
			...base,
			payload
		};
		if (!want || canonical(payload) === want) return out;
	}
	return why;
}
const groundMath = (node, ctx) => {
	const n = node;
	const r = replay$2(n, ctx, problemsInScope(ctx, n.source.utterances[0].id), canonical(n.payload));
	if (typeof r === "string") return r;
	return {
		payload: r.payload,
		spoken_names: NAMES$3,
		role: r.role,
		confidence: r.confidence,
		amber: r.amber
	};
};
const MATHS_GROUNDING = {
	"math.problem": groundMath,
	"math.parts": groundMath,
	"math.step": groundMath,
	"math.equation": groundMath,
	"text.raw": groundMath
};

// web/src/demos/mathsReading.ts
const MODEL = /^[\w.:@-]{1,80}$/;
const mathsReading = {
	words: (node) => {
		const p = node.payload;
		return node.type === "text.raw" && node.amber && p.kind === "raw" ? p.text : void 0;
	},
	ops: (node, { ast, label }, { answer, index, of, model }, store) => {
		const words = node.payload.text;
		const numbers = store.all().flatMap((n) => n.spoken_names).map((x) => Number(x.match(/^equation (\d+)$/)?.[1] ?? 0));
		const payload = {
			kind: "equation",
			expr: ast,
			ai: {
				by: "Claude",
				...model && MODEL.test(model) ? { model } : {},
				words,
				picked: index,
				of
			}
		};
		const made = makeNode({
			type: "math.equation",
			payload,
			order: node.order,
			spoken_names: [`equation ${Math.max(0, ...numbers) + 1}`],
			source: {
				utterances: [...node.source.utterances, {
					id: answer.seq,
					span: [0, answer.text.length]
				}],
				transform: "T4"
			},
			confidence: { parse: 0 },
			aiTouched: true
		}, store);
		const as = {
			transform: "T4",
			actor: "ai_proposal"
		};
		return [{
			kind: "delete",
			target: node.id,
			...as,
			label: "the unread words give way to an AI reading (they stay in Layer A)"
		}, {
			kind: "insert",
			target: made.id,
			node: made,
			...as,
			label: `AI reading ${index} of ${of} by Claude, picked by the student: ${label}`
		}];
	}
};

// web/src/demos/mathsModule.ts
const cap$4 = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const mathsModule = {
	id: "maths",
	compile: compileMaths,
	validatorPrefix: ["math.", "text.raw"],
	validator: validateMath,
	describe(node, level) {
		const p = node.payload;
		const name = cap$4(node.spoken_names[0] ?? "This");
		switch (p.kind) {
			case "problem": return `${name}, the problem: ${speak(p.expr, level)}.`;
			case "parts": {
				const du = p.du ? p.du.k === "num" && p.du.v === 1 ? "d x" : `${speak(p.du, level)} d x` : "not given";
				return `${name}, by parts: u equals ${speak(p.u, level)}, and d v equals ${speak(p.dv, level)} d x. So d u equals ${du}, and v equals ${p.v ? speak(p.v, level) : "not given"}.`;
			}
			case "step": return p.lhs ? `${name}: ${speak(p.lhs, level)} equals ${speak(p.rhs, level)}.` : `${name}: equals ${speak(p.rhs, level)}.`;
			case "equation": return p.pending ? `${name}: waiting for your answer. ${p.pending.question}` : `${name}: ${speak(p.expr, level)}.${p.ai ? ` An AI reading by ${p.ai.by}, picked by you.` : ""}`;
			case "raw": return `${name}: kept exactly as typed, "${p.text}". ${p.reason}.`;
		}
	},
	getExpr: mathExprOf,
	setExpr: (node, expr) => setMathExpr(node.payload, expr),
	grounding: MATHS_GROUNDING,
	reading: mathsReading,
	summary(store) {
		const steps = store.all().filter((n) => n.role?.startsWith("derivation")).length;
		return steps ? `The derivation has ${numberWords(steps)} steps.` : "";
	}
};

// web/src/core/physics/fbd.ts
const KIND_NAME = {
	weight: "Weight",
	normal: "Normal force",
	friction: "Friction",
	applied: "Applied force"
};
const DIR_WORDS = {
	down: "vertically downward",
	up: "vertically upward",
	"down-slope": "down the slope",
	"up-slope": "up the slope",
	"normal-out": "perpendicular to the slope, away from it",
	"normal-in": "perpendicular to the slope, into it"
};
const AT_WORDS = {
	centre: "at the centre",
	contact: "at the contact surface"
};
function dirDeg(dir, slopeDeg) {
	const norm = (d) => (d % 360 + 360) % 360;
	switch (dir) {
		case "down": return 270;
		case "up": return 90;
		case "down-slope": return norm(-slopeDeg);
		case "up-slope": return norm(180 - slopeDeg);
		case "normal-out": return norm(90 - slopeDeg);
		case "normal-in": return norm(270 - slopeDeg);
	}
}
function forceLabel(f) {
	if (f.symbol) return f.symbol;
	if (f.magnitude) return toPlain(f.magnitude).replace(/\s+/g, "");
	return f.kind === "weight" ? "mg" : "?";
}
const SCHEMATIC = 30;
const ARROW = 70;
function buildFbd(opts) {
	const deg0 = opts.slope === false ? 0 : SCHEMATIC;
	const a = deg0 * Math.PI / 180;
	const x1 = 30;
	const x2 = 330;
	const y2 = deg0 ? 230 : 160;
	const y1 = y2 - 300 * Math.tan(a);
	const n = {
		x: Math.sin(a),
		y: -Math.cos(a)
	};
	const P = {
		x: 180,
		y: (y1 + y2) / 2
	};
	const w = 70;
	const h = 44;
	const C = {
		x: P.x + n.x * (h / 2),
		y: P.y + n.y * (h / 2)
	};
	const r1 = (v) => Math.round(v * 10) / 10;
	const arrows = opts.forces.map((f, i) => {
		const deg = dirDeg(f.dir, deg0);
		const rad = deg * Math.PI / 180;
		const d = {
			x: Math.cos(rad),
			y: -Math.sin(rad)
		};
		const start = f.at === "centre" ? C : {
			x: P.x + n.x * 2,
			y: P.y + n.y * 2
		};
		const len = f.kind === "normal" || f.kind === "applied" ? 95 : ARROW;
		const side = f.dir === "up-slope" || f.dir === "down-slope" ? f.at === "contact" ? -18 : 12 : 0;
		const end = {
			x: start.x + d.x * len,
			y: start.y + d.y * len
		};
		return {
			id: `a${i + 1}`,
			claim: f.id,
			kind: f.kind,
			label: forceLabel(f),
			dir: f.dir,
			dirDeg: deg,
			at: f.at,
			x1: r1(start.x),
			y1: r1(start.y),
			x2: r1(end.x),
			y2: r1(end.y),
			lx: r1(end.x + d.x * (side ? 4 : 16) + n.x * side),
			ly: r1(end.y + d.y * (side ? 4 : 16) + n.y * side + 5)
		};
	});
	return {
		kind: "fbd",
		schematicDeg: deg0,
		angleSym: opts.angleSym,
		...opts.statedOnly ? { statedOnly: true } : {},
		surface: {
			x1,
			y1: r1(y1),
			x2,
			y2,
			baseX: x1
		},
		body: {
			id: "b1",
			label: opts.bodyLabel,
			shape: "box",
			cx: r1(C.x),
			cy: r1(C.y),
			w,
			h,
			rotDeg: deg0,
			contactX: r1(P.x),
			contactY: r1(P.y)
		},
		arrows
	};
}
function describeFbd(scene, forces) {
	const byId = new Map(forces.map((f) => [f.id, f]));
	const angle = scene.angleSym ? ` at angle ${speak({
		k: "sym",
		name: scene.angleSym
	})}` : "";
	const k = scene.arrows.length;
	return [`Free-body diagram: ${scene.body.label}${scene.schematicDeg ? ` on a slope${angle}` : ""}, ${k} force${k === 1 ? "" : "s"}.`, ...scene.arrows.map((ar) => {
		const f = byId.get(ar.claim);
		return `${KIND_NAME[ar.kind]}${f?.symbol ? ` ${f.symbol}` : f?.magnitude ? ` ${speak(f.magnitude)}` : ""}${f?.symbol && f.magnitude ? `, equal to ${speak(f.magnitude)}` : ""}, ${scene.statedOnly && ar.dir === "normal-out" ? "perpendicular to the slope" : DIR_WORDS[ar.dir]}${scene.statedOnly && !f?.atStated ? "" : `, ${AT_WORDS[ar.at]}`}.`;
	})].join(" ");
}

// web/src/core/physics/graph.ts
function sampleLine(a, v0 = 0, tMax = 5, step = .5) {
	const out = [];
	const n = Math.round(tMax / step);
	for (let i = 0; i <= n; i++) {
		const t = i * step;
		out.push({
			t,
			v: v0 + a * t
		});
	}
	return out;
}
function fitSlope(points) {
	const n = points.length;
	if (n < 2) return NaN;
	const mt = points.reduce((s, p) => s + p.t, 0) / n;
	const mv = points.reduce((s, p) => s + p.v, 0) / n;
	let num = 0;
	let den = 0;
	for (const p of points) {
		num += (p.t - mt) * (p.v - mv);
		den += (p.t - mt) ** 2;
	}
	return num / den;
}
const fmt2 = (x) => Math.abs(x) < .005 ? "0" : x.toFixed(2);

// web/src/core/physics/units.ts
const DIMLESS = {
	M: 0,
	L: 0,
	T: 0
};
const MASS = {
	M: 1,
	L: 0,
	T: 0
};
const TIME = {
	M: 0,
	L: 0,
	T: 1
};
const VELOCITY = {
	M: 0,
	L: 1,
	T: -1
};
const ACCEL = {
	M: 0,
	L: 1,
	T: -2
};
const FORCE = {
	M: 1,
	L: 1,
	T: -2
};
var DimensionError = class extends Error {
	unchecked;
	constructor(message, unchecked = false) {
		super(message);
		this.unchecked = unchecked;
	}
};
const EPS = 1e-9;
const dimEq = (a, b) => Math.abs(a.M - b.M) < EPS && Math.abs(a.L - b.L) < EPS && Math.abs(a.T - b.T) < EPS;
const isDimless = (d) => dimEq(d, DIMLESS);
const plus = (a, b) => a && b && {
	M: a.M + b.M,
	L: a.L + b.L,
	T: a.T + b.T
};
const scale = (a, k) => a && {
	M: a.M * k,
	L: a.L * k,
	T: a.T * k
};
const noValue = (what) => new DimensionError(`There is ${what}, so there is nothing to check.`, true);
const SUP = {
	"-": "⁻",
	"0": "⁰",
	"1": "¹",
	"2": "²",
	"3": "³",
	"4": "⁴",
	"5": "⁵",
	"6": "⁶",
	"7": "⁷",
	"8": "⁸",
	"9": "⁹",
	".": "·"
};
const sup = (k) => k === 1 ? "" : Number.isInteger(k) ? String(k).split("").map((c) => SUP[c] ?? c).join("") : `^${+k.toFixed(3)}`;
function formatUnit(d) {
	if (isDimless(d)) return "dimensionless";
	const parts = [
		["kg", d.M],
		["m", d.L],
		["s", d.T]
	];
	const top = parts.filter(([, k]) => k > EPS).map(([u, k]) => u + sup(k));
	const bottom = parts.filter(([, k]) => k < -1e-9).map(([u, k]) => u + sup(-k));
	const num = top.length ? top.join("·") : "1";
	return bottom.length ? `${num}/${bottom.join("·")}` : num;
}
function formatDim(d) {
	if (isDimless(d)) return "1";
	return [
		["M", d.M],
		["L", d.L],
		["T", d.T]
	].filter(([, k]) => Math.abs(k) > EPS).map(([s, k]) => s + sup(k)).join(" ");
}
function literalExponent(e) {
	if (e.k === "num") return e.v;
	if (e.k === "neg") {
		const v = literalExponent(e.arg);
		return v === void 0 ? void 0 : -v;
	}
	if (e.k === "div") {
		const a = literalExponent(e.num);
		const b = literalExponent(e.den);
		return a === void 0 || !b ? void 0 : a / b;
	}
}
function dimOrZero(n, env) {
	switch (n.k) {
		case "num": return n.v === 0 ? null : DIMLESS;
		case "sym": {
			const d = env[n.name];
			if (!d) throw new DimensionError(`No unit is known for ${toPlain(n)}.`, true);
			return d;
		}
		case "neg": return dimOrZero(n.arg, env);
		case "add": {
			const ds = n.args.map((arg) => ({
				arg,
				d: dimOrZero(arg, env)
			})).filter((t) => t.d !== null);
			for (const { arg, d } of ds.slice(1)) if (!dimEq(ds[0].d, d)) throw new DimensionError(`${toPlain(ds[0].arg)} has units ${formatUnit(ds[0].d)} but ${toPlain(arg.k === "neg" ? arg.arg : arg)} has units ${formatUnit(d)}, so they cannot be added.`);
			return ds.length ? ds[0].d : null;
		}
		case "mul": return n.args.map((a) => dimOrZero(a, env)).reduce(plus, DIMLESS);
		case "div": {
			const top = dimOrZero(n.num, env);
			const bottom = dimOrZero(n.den, env);
			if (!bottom) throw noValue("a division by zero");
			return plus(top, scale(bottom, -1));
		}
		case "pow": {
			const b = dimOrZero(n.base, env);
			const k = literalExponent(n.exp);
			if (k !== void 0) {
				if (!b && k <= 0) throw noValue("zero to a power that is not positive");
				return scale(b, k);
			}
			const e = dimOrZero(n.exp, env);
			if (e && !isDimless(e)) throw new DimensionError(`The exponent ${toPlain(n.exp)} must be dimensionless.`);
			if (!b) throw noValue("zero to a power that may not be positive");
			if (!isDimless(b)) throw new DimensionError(`${toPlain(n.base)} has units ${formatUnit(b)}, so it cannot be raised to the symbolic power ${toPlain(n.exp)}.`);
			return DIMLESS;
		}
		case "fn": {
			const a = dimOrZero(n.arg, env);
			if (!a && (n.name === "ln" || n.name === "log")) throw noValue("the logarithm of zero");
			if (n.name === "sqrt") return scale(a, .5);
			if (a && !isDimless(a)) throw new DimensionError(`${n.name} needs a dimensionless argument, but ${toPlain(n.arg)} has units ${formatUnit(a)}.`);
			return DIMLESS;
		}
		case "deriv":
		case "int": {
			const d = env[n.v];
			if (!d) throw new DimensionError(`No unit is known for ${toPlain({
				k: "sym",
				name: n.v
			})}.`, true);
			return plus(dimOrZero(n.body, env), scale(d, n.k === "int" ? 1 : -1));
		}
		case "eq": throw new DimensionError("An equation has no single unit; check both sides.");
	}
}
const dimOf = (n, env) => dimOrZero(n, env) ?? DIMLESS;
function checkDimensions(e, env) {
	try {
		if (e.k !== "eq") return {
			ok: true,
			dim: dimOf(e, env)
		};
		const l = dimOrZero(e.lhs, env);
		const r = dimOrZero(e.rhs, env);
		if (!l || !r) return {
			ok: true,
			dim: l ?? r ?? DIMLESS
		};
		if (!dimEq(l, r)) return {
			ok: false,
			detail: `The left side has units ${formatUnit(l)} but the right side has units ${formatUnit(r)}.`
		};
		return {
			ok: true,
			dim: l
		};
	} catch (err) {
		if (err instanceof DimensionError) return {
			ok: false,
			detail: err.message,
			...err.unchecked ? { unchecked: true } : {}
		};
		throw err;
	}
}

// web/src/demos/tamil.ts
const REVIEW_LABEL = "needs teacher review";
const G = (ta, en) => ({
	ta,
	en,
	review: REVIEW_LABEL
});
const TA_GLOSSARY = [
	G("கட்டை", "block"),
	G("நிறை", "mass"),
	G("சாய்தள", "incline"),
	G("சொரசொரப்பான", "rough"),
	G("கோணம்", "angle"),
	G("சறுக்கு", "slides"),
	G("ஓய்விலிருந்து", "from rest"),
	G("ஈர்ப்பு விசை", "gravity"),
	G("செங்குத்தாக கீழ்நோக்கி", "vertically downwards"),
	G("உராய்வு விசை", "friction"),
	G("சாய்வில் மேல்நோக்கி", "up the slope"),
	G("சாய்வில் கீழ்நோக்கி", "down the slope"),
	G("செங்குத்து விசை", "normal force"),
	G("சாய்தளத்திற்கு செங்குத்த", "perpendicular to the slope"),
	G("முடுக்கம்", "acceleration"),
	G("பாகை", "degrees"),
	G("செலுத்தப்பட்ட விசை", "applied force")
];
const MATH_WORDS = [
	[/அடைப்பு\s*திற/g, "open bracket"],
	[/அடைப்பு\s*மூடு/g, "close bracket"],
	[/கழித்தல்/g, "minus"],
	[/கூட்டல்/g, "plus"],
	[/பெருக்கல்/g, "times"],
	[/வகுத்தல்/g, "over"],
	[/வர்க்கம்/g, "squared"]
];
const TAMIL = /[஀-௿]/;
const isTamil = (s) => TAMIL.test(s);
function latin(fragment) {
	let s = fragment;
	for (const [re, en] of MATH_WORDS) s = s.replace(re, ` ${en} `);
	s = s.replace(/செங்குத்து\s*விசை[஀-௿]*/g, " the normal force ");
	s = s.replace(/[஀-௿]+/g, " ");
	return s.replace(/[,.]/g, " ").replace(/\s+/g, " ").trim();
}
function tamilToEnglish(s) {
	const hits = TA_GLOSSARY.filter((g) => s.includes(g.ta)).map(({ ta, en }) => ({
		ta,
		en
	}));
	const has = (t) => s.includes(t);
	let m;
	if (has("கட்டை") && has("சறுக்கு")) {
		const mass = s.match(/நிறை\s+([A-Za-z])\b/)?.[1];
		const angle = s.match(/கோணம்\s+([A-Za-z]+)/)?.[1];
		const rest = has("ஓய்விலிருந்து") ? " starts from rest and" : "";
		const dir = has("மேலே") ? " up" : has("கீழே") ? " down" : "";
		const incline = has("சாய்தள");
		const rough = has("சொரசொரப்பான") ? "rough " : "";
		const where = incline ? ` a ${rough}incline` : "";
		return {
			en: `A block${mass ? ` of mass ${mass}` : ""}${rest} slides${dir}${where}${angle ? ` at angle ${angle}` : ""}.`,
			hits
		};
	}
	if (has("உராய்வு")) {
		const dir = has("மேல்நோக்கி") ? " up the slope" : has("கீழ்நோக்கி") ? " down the slope" : "";
		m = s.match(/அது\s+(.+?)\s*சமம்/);
		return {
			en: `Friction acts${dir}${m ? ` and equals ${latin(m[1])}` : ""}.`,
			hits
		};
	}
	if ((m = s.match(/செங்குத்து\s+விசை\s+([A-Za-z])\b/)) || has("செங்குத்து விசை")) {
		const symbol = m ? ` ${m[1]}` : "";
		const mag = s.match(/அது\s+(.+?)\s*(?:க்குச்?\s*)?சமம்/);
		return {
			en: `The normal force${symbol}${has("சாய்தளத்திற்கு செங்குத்த") ? " is perpendicular to the slope" : ""}${mag ? ` and equals ${latin(mag[1])}` : ""}.`,
			hits
		};
	}
	if (has("ஈர்ப்பு") || has("எடை")) {
		const expr = s.match(/(?:ஈர்ப்பு\s+விசை|எடை)\s+([A-Za-z0-9 ]+?)\s+(?=[஀-௿])/)?.[1];
		return {
			en: `Gravity${expr ? ` ${expr.trim()}` : ""} acts${has("கீழ்நோக்கி") ? " vertically downwards" : ""}.`,
			hits
		};
	}
	if (m = s.match(/முடுக்கம்\s+(.+)$/)) return {
		en: `So the acceleration is ${latin(m[1].replace(/(?:க்குச்?\s*)?சமம்/g, " "))}.`,
		hits
	};
	if (has("பாகை") || /\bmu\s+\d/.test(s)) {
		const parts = [];
		const ang = s.match(/கோணம்\s+(\d+(?:\.\d+)?)\s*பாகை/);
		const mu = s.match(/\bmu\s+(\d*\.?\d+)/);
		const g = s.match(/\bg\s+(\d+(?:\.\d+)?)/);
		if (ang) parts.push(`the angle is ${ang[1]} degrees`);
		if (mu) parts.push(`mu is ${mu[1]}`);
		if (g) parts.push(`g is ${g[1]}`);
		if (!parts.length) return void 0;
		const text = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0];
		return {
			en: `${text.charAt(0).toUpperCase()}${text.slice(1)}.`,
			hits
		};
	}
}
const fmtNum = (v) => Number.isInteger(v) ? String(v) : String(+v.toFixed(6));
function speakTa(n) {
	const s = (m) => {
		switch (m.k) {
			case "num": return fmtNum(m.v);
			case "sym": return m.name;
			case "add": return m.args.map((a, i) => a.k === "neg" ? `கழித்தல் ${s(a.arg)}` : i ? `கூட்டல் ${s(a)}` : s(a)).join(" ");
			case "neg": return `கழித்தல் ${s(m.arg)}`;
			case "mul": return m.args.map((a) => a.k === "add" ? `அடைப்பு திற ${s(a)} அடைப்பு மூடு` : s(a)).join(" ");
			case "div": return `${s(m.num)} வகுத்தல் ${s(m.den)}`;
			case "pow": return m.exp.k === "num" && m.exp.v === 2 ? `${s(m.base)} வர்க்கம்` : `${s(m.base)} power ${s(m.exp)}`;
			case "fn": return `${m.name} ${s(m.arg)}`;
			case "eq": return `${s(m.lhs)} சமம் ${s(m.rhs)}`;
			default: return "";
		}
	};
	return s(n).replace(/\s+/g, " ").trim();
}
const TA = {
	block: "கட்டை",
	down: "சாய்தளத்தில் கீழே சறுக்குகிறது",
	up: "சாய்தளத்தில் மேலே சறுக்குகிறது",
	weight: "ஈர்ப்பு விசை",
	vertDown: "செங்குத்தாக கீழ்நோக்கி",
	friction: "உராய்வு விசை",
	upSlope: "சாய்வில் மேல்நோக்கி",
	downSlope: "சாய்வில் கீழ்நோக்கி",
	normal: "செங்குத்து விசை",
	perp: "சாய்தளத்திற்கு செங்குத்தாக",
	applied: "செலுத்தப்பட்ட விசை",
	accel: "முடுக்கம்",
	angle: "கோணம்",
	degrees: "பாகை",
	equals: "சமம்",
	mass: "நிறை"
};

// web/src/demos/oral.ts
const ORAL_QUESTION = "Why does a larger μ reduce the acceleration?";
const ORAL_POINTS = [
	{
		id: "p1",
		name: "friction = μN = μmg cos θ, so friction grows with μ",
		hint: "You did not say how the size of the friction depends on μ.",
		alternatives: [[
			/\bmu\b|μ|coefficient/i,
			/\bfriction/i,
			/\b(times|bigger|larger|greater|more|increases?|higher|grows?|proportional)\b/i
		]]
	},
	{
		id: "p2",
		name: "friction opposes the motion",
		hint: "You did not say which way friction acts compared with the motion.",
		alternatives: [[/\bfriction|\bit\b/i, /\b(oppos\w*|against|resist\w*|backwards?|up the slope|slows?)\b/i]]
	},
	{
		id: "p3",
		name: "the net force down the slope, mg sin θ − μmg cos θ, shrinks, so a = F_net/m falls",
		hint: "You did not say what happens to the net force down the slope.",
		alternatives: [[/\b(net|resultant|overall|total|unbalanced|remaining)\b/i, /\bforce\b/i], [/\bsin\b/i, /\b(minus|less|smaller)\b/i]]
	}
];
function clauses(answer) {
	return answer.split(/[,;.!?]|\s+\b(?:and|so|because|which|but|therefore)\b\s+/i).map((c) => c.trim().replace(/^(because|so|and|which|but|therefore)\s+/i, "").trim()).filter(Boolean);
}
function assessAnswer(answer) {
	const cs = clauses(answer);
	return ORAL_POINTS.map((p) => {
		const quotes = cs.filter((c) => p.alternatives.some((alt) => alt.every((re) => re.test(c))));
		return {
			id: p.id,
			name: p.name,
			present: quotes.length > 0,
			quotes,
			hint: quotes.length ? void 0 : p.hint
		};
	});
}
function feedbackText(answer, fb) {
	const lines = fb.map((p) => p.present ? `Present: ${p.name}. In your words: ${p.quotes.map((q) => `“${q}”`).join(" and ")}.` : `Missing: ${p.name}. ${p.hint}`);
	return `Feedback on your answer (Experimental, rule-based, not a grade). You said: “${answer.trim()}” ${lines.join(" ")}`;
}

// web/src/demos/physics.ts
const TYPES$3 = {
	prose: "text.prose",
	equations: "physics.equations",
	fbd: "diagram.fbd",
	graph: "data.graph",
	table: "data.table",
	setup: "physics.claims.setup",
	forces: "physics.claims.forces",
	params: "physics.claims.params",
	oral: "oral.defence"
};
const PROJECTIONS = [
	"prose",
	"equations",
	"fbd",
	"graph",
	"table"
];
const DERIVED = [
	"fbd",
	"graph",
	"table"
];
const NAMES$2 = {
	prose: [
		"the prose",
		"prose",
		"the explanation",
		"my explanation",
		"the sentences"
	],
	equations: ["the equations", "equations"],
	fbd: [
		"the free-body diagram",
		"free-body diagram",
		"the free body diagram",
		"the diagram",
		"the fbd",
		"the force diagram"
	],
	graph: [
		"the v–t graph",
		"the graph",
		"the v-t graph",
		"the velocity-time graph",
		"the velocity time graph"
	],
	table: [
		"the variables table",
		"the table",
		"the variables",
		"the units table",
		"the variables and units table"
	],
	setup: [
		"the setup",
		"the motion",
		"the assumptions"
	],
	forces: ["the forces", "the force claims"],
	params: ["the parameters", "the values"]
};
const eqNames = (k) => [...NAMES$2.equations, ...Array.from({ length: k }, (_, i) => `equation ${i + 1}`)];
const clone$3 = (x) => JSON.parse(JSON.stringify(x));
const same$4 = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const GREEK = {
	theta: "θ",
	mu: "μ",
	alpha: "α",
	beta: "β",
	phi: "φ"
};
const pretty = (s) => GREEK[s] ?? s;
function splitPhysSentences(text) {
	const out = [];
	let start = 0;
	for (let i = 0; i <= text.length; i++) {
		if (!(i === text.length || ".?!".includes(text[i]) && (i + 1 >= text.length || /\s/.test(text[i + 1])))) continue;
		const raw = text.slice(start, i);
		const s = raw.trim();
		if (s) {
			const off = start + raw.indexOf(s);
			out.push({
				s,
				start: off,
				end: off + s.length
			});
		}
		start = i + 1;
	}
	return out;
}
function restoreCase(n, text) {
	const upper = new Set([...text.matchAll(/(?<![A-Za-z])([A-Z])(?![A-Za-z])/g)].map((m) => m[1]));
	const lower = new Set([...text.matchAll(/(?<![A-Za-z])([a-z])(?![A-Za-z])/g)].map((m) => m[1]));
	const walk = (m) => {
		if (m.k === "sym" && /^[a-z]$/.test(m.name) && upper.has(m.name.toUpperCase()) && !lower.has(m.name)) return {
			...m,
			name: m.name.toUpperCase()
		};
		return mapChildren(m, walk);
	};
	return walk(n);
}
const parsePhys = (s) => restoreCase(stripIds(parseMath(s)), s);
function forceDir(l) {
	if (/\bup (?:the )?(?:slope|incline|plane|ramp)\b|\bup-slope\b/.test(l)) return "up-slope";
	if (/\bdown (?:the )?(?:slope|incline|plane|ramp)\b|\bdown-slope\b/.test(l)) return "down-slope";
	if (/\b(?:perpendicular|normal|at right angles) (?:to|from) (?:the )?(?:slope|incline|surface|plane)\b/.test(l)) return "normal-out";
	if (/\b(?:vertically down(?:wards?)?|straight down|downwards?)\b/.test(l)) return "down";
	if (/\b(?:vertically up(?:wards?)?|upwards?)\b/.test(l)) return "up";
}
function extractClaims(sentence, statedOnly = false) {
	const items = extractAll(sentence, statedOnly);
	return statedOnly ? items.filter((i) => i.k !== "assumption") : items;
}
function extractAll(sentence, statedOnly) {
	const s = sentence.replace(/θ/g, "theta").replace(/μ/g, "mu").replace(/[.?!]+$/, "").trim();
	const l = s.toLowerCase();
	const items = [];
	let m;
	if (!(/\b(gravity|weight|gravitational force|friction|frictional force|normal (?:force|reaction)|applied force)\b/.test(l) && /\b(acts?|acting|equals|is equal to|is perpendicular|pushes|pulls)\b/.test(l))) {
		if (m = l.match(/\b(block|box|crate|object|body)\b(?:\s+of\s+mass\s+([a-z])\b)?/)) items.push({
			k: "body",
			label: m[1],
			mass: m[2]
		});
		if (m = l.match(/\b(?:slides?|sliding|slid|moves?|moving|slips?|slipping|accelerates?|accelerating)\b(?:\s+\w+){0,2}?\s+(down|up)\b/)) {
			items.push({
				k: "motion",
				dir: m[1] === "down" ? "down-slope" : "up-slope"
			});
			items.push({
				k: "assumption",
				text: "The block is sliding, so the friction is kinetic: f = μN."
			});
		} else if (/\b(at rest|stationary|does not move|doesn't move)\b/.test(l) && !/\bfrom rest\b/.test(l)) items.push({
			k: "motion",
			dir: "rest"
		});
		if (/\bfrom rest\b|\breleased\b/.test(l)) {
			items.push({ k: "fromRest" });
			items.push({
				k: "assumption",
				text: "The block starts from rest: v = 0 at t = 0."
			});
		}
		const rough = /\brough\b/.test(l) ? true : /\b(smooth|frictionless)\b/.test(l) ? false : void 0;
		const ang = l.match(/\bangle\s+(theta|alpha|phi|beta)\b/);
		if (rough !== void 0 || ang && /\b(incline|slope|ramp|plane)\b/.test(l)) {
			items.push({
				k: "surface",
				rough,
				angleSym: ang?.[1]
			});
			if (rough) items.push({
				k: "assumption",
				text: "The surface is rough, so friction acts on the block."
			});
			if (ang) items.push({
				k: "assumption",
				text: `The incline is a flat plane at a fixed angle ${pretty(ang[1])}.`
			});
		}
	} else {
		const stated = forceDir(l);
		const dir = stated;
		const orDefault = (d) => stated ?? (statedOnly ? void 0 : d);
		const atStated = /\bat the (?:centre|center|contact)\b/.test(l) || void 0;
		const magText = s.match(/\b(?:equals|is equal to)\s+(.+)$/i)?.[1];
		const mag = (txt) => txt ? parsePhys(txt.replace(/\b(?:the )?normal (?:force|reaction)\b/gi, "N")) : void 0;
		if (/\bfriction(?:al force)?\b/.test(l) && !/coefficient of friction/.test(l)) {
			const magnitude = mag(magText);
			items.push({
				k: "force",
				kind: "friction",
				symbol: "f",
				dir,
				at: "contact",
				atStated,
				magnitude
			});
			if (magnitude) items.push({
				k: "equation",
				quantity: "f",
				expr: eq(sym("f"), magnitude)
			});
		} else if (m = s.match(/\bnormal (?:force|reaction)\b(?:\s+([A-Za-z])\b)?/i)) {
			const symbol = m[1] ? m[1].toUpperCase() : "N";
			const magnitude = mag(magText);
			items.push({
				k: "force",
				kind: "normal",
				symbol,
				dir: orDefault("normal-out"),
				at: "contact",
				atStated,
				magnitude
			});
			if (magnitude) items.push({
				k: "equation",
				quantity: symbol,
				expr: eq(sym(symbol), magnitude)
			});
		} else if (m = s.match(/\bapplied force\s+([A-Za-z])\b/i)) items.push({
			k: "force",
			kind: "applied",
			symbol: m[1].toUpperCase(),
			dir,
			at: /\bcontact\b/.test(l) ? "contact" : "centre",
			atStated,
			magnitude: mag(magText)
		});
		else {
			const mm = s.match(/\b(?:gravity|weight|gravitational force)\s+(?:of\s+|is\s+)?(.+?)\s+acts?\b/i);
			const magnitude = mm ? parsePhys(mm[1]) : mag(magText);
			items.push({
				k: "force",
				kind: "weight",
				dir: orDefault("down"),
				at: "centre",
				atStated,
				magnitude
			});
		}
	}
	if ((m = s.match(/\bacceleration(?:\s+a)?\s+(?:is|equals|is equal to|=)\s+(.+)$/i)) || (m = s.match(/^(?:so |hence |thus |therefore )?a\s+(?:equals|=|is equal to)\s+(.+)$/))) items.push({
		k: "equation",
		quantity: "a",
		expr: eq(sym("a"), parsePhys(m[1]))
	});
	const P = (re, symName, unit, group = 1) => {
		const mm = s.match(re);
		if (mm) items.push({
			k: "param",
			sym: typeof symName === "string" ? symName : symName(mm),
			value: parseFloat(mm[group]),
			unit
		});
	};
	P(/\bangle(?:\s+theta)?\s+(?:is|equals|=|of)\s+(\d+(?:\.\d+)?)\s*(?:degrees?|°)/i, "@angle", "deg");
	P(/\b(?:mu|coefficient of (?:kinetic )?friction)\s+(?:is|equals|=)\s+(\d*\.?\d+)/i, "mu", "");
	P(/\bg\s+(?:is|equals|=)\s+(\d+(?:\.\d+)?)/, "g", !statedOnly || /\bmet(?:re|er)s? per second squared\b|m\/s(?:²|\^2)/i.test(s) ? "m/s²" : "");
	P(/\b(?:m|mass)\s+(?:is|equals|=)\s+(\d+(?:\.\d+)?)\s*(?:kilograms?|kg)\b/, "@mass", "kg");
	P(/\b([A-Z])\s+(?:is|equals|=)\s+(\d+(?:\.\d+)?)\s*(?:newtons?|N)\b/, (mm) => mm[1], "N", 2);
	return items;
}
function emptyState() {
	return {
		setup: {
			kind: "setup",
			body: {
				label: "block",
				mass: "m"
			},
			surface: { angleSym: "theta" },
			assumptions: []
		},
		forces: {
			kind: "forces",
			forces: []
		},
		params: {
			kind: "params",
			params: []
		},
		equations: {
			kind: "equations",
			lines: []
		}
	};
}
const addNote = (notes, n, text) => {
	if (n === void 0) return;
	const cur = notes.get(n) ?? [];
	if (!cur.includes(text)) cur.push(text);
	notes.set(n, cur);
};
function fold(st, items, notes = /* @__PURE__ */ new Map()) {
	for (const it of items) {
		const n = it.n;
		switch (it.k) {
			case "body":
				st.setup.body = {
					label: it.label,
					mass: it.mass ?? st.setup.body.mass,
					massStated: !!it.mass || st.setup.body.massStated,
					sentence: n
				};
				break;
			case "motion":
				if (st.setup.motion?.sentence && st.setup.motion.sentence !== n && st.setup.motion.dir !== it.dir) addNote(notes, st.setup.motion.sentence, `Motion restated in sentence ${n}.`);
				st.setup.motion = {
					dir: it.dir,
					sentence: n
				};
				break;
			case "surface":
				st.setup.surface = {
					rough: it.rough ?? st.setup.surface.rough,
					angleSym: it.angleSym ?? st.setup.surface.angleSym,
					angleStated: !!it.angleSym || st.setup.surface.angleStated,
					sentence: n
				};
				break;
			case "fromRest":
				st.setup.fromRest = { sentence: n };
				break;
			case "assumption":
				if (!st.setup.assumptions.some((a) => a.text === it.text)) st.setup.assumptions.push({
					id: `as${st.setup.assumptions.length + 1}`,
					text: it.text,
					sentence: n
				});
				break;
			case "force": {
				const ex = st.forces.forces.find((f) => f.kind === it.kind && (it.kind !== "applied" || f.symbol === it.symbol));
				if (ex) {
					if (it.dir) {
						if (ex.sentence !== void 0 && ex.sentence !== n) addNote(notes, ex.sentence, `${KIND_NAME[it.kind]} direction restated in sentence ${n}.`);
						ex.dir = it.dir;
						ex.sentence = n;
						delete ex.commandSeq;
					}
					if (it.magnitude) {
						if (ex.magSentence !== void 0 && ex.magSentence !== n) addNote(notes, ex.magSentence, `${KIND_NAME[it.kind]} magnitude restated in sentence ${n}.`);
						ex.magnitude = it.magnitude;
						ex.magSentence = n;
					}
					if (it.symbol) ex.symbol = it.symbol;
					if (it.atStated) Object.assign(ex, {
						at: it.at,
						atStated: true
					});
				} else {
					const next = Math.max(0, ...st.forces.forces.map((f) => parseInt(f.id.slice(1), 10))) + 1;
					st.forces.forces.push({
						id: `f${next}`,
						kind: it.kind,
						symbol: it.symbol,
						dir: it.dir,
						at: it.at,
						atStated: it.atStated,
						magnitude: it.magnitude,
						sentence: it.dir ? n : void 0,
						magSentence: it.magnitude ? n : void 0
					});
				}
				break;
			}
			case "equation": {
				const ex = st.equations.lines.find((x) => x.quantity === it.quantity);
				if (ex) {
					if (ex.sentence !== void 0 && ex.sentence !== n) addNote(notes, ex.sentence, `Equation for ${pretty(it.quantity)} restated in sentence ${n}.`);
					ex.expr = it.expr;
					ex.sentence = n;
				} else {
					const next = Math.max(0, ...st.equations.lines.map((x) => parseInt(x.id.slice(1), 10))) + 1;
					st.equations.lines.push({
						id: `e${next}`,
						quantity: it.quantity,
						expr: it.expr,
						sentence: n
					});
				}
				break;
			}
			case "param": {
				const symName = it.sym === "@angle" ? st.setup.surface.angleSym : it.sym === "@mass" ? st.setup.body.mass : it.sym;
				const ex = st.params.params.find((p) => p.sym === symName);
				if (ex) {
					if (ex.sentence !== void 0 && ex.sentence !== n && ex.value !== it.value) addNote(notes, ex.sentence, `Value of ${pretty(symName)} restated in sentence ${n}.`);
					Object.assign(ex, {
						value: it.value,
						unit: it.unit,
						sentence: n
					});
					delete ex.commandSeq;
				} else st.params.params.push({
					sym: symName,
					value: it.value,
					unit: it.unit,
					sentence: n
				});
				break;
			}
		}
	}
	return st;
}
function liftSentence(s) {
	const en = s.src ? tamilToEnglish(s.src)?.en ?? "" : s.text;
	if (!en) return [];
	try {
		return extractClaims(en).map((i) => ({
			...i,
			n: s.n
		}));
	} catch {
		return [];
	}
}
function docOf$3(store) {
	const all = store.all();
	const out = {};
	for (const key of Object.keys(NAMES$2)) {
		const n = all.find((x) => x.type === TYPES$3[key]);
		if (!n) return void 0;
		out[key] = n;
	}
	return out;
}
function stateOf$1(doc) {
	return clone$3({
		setup: doc.setup.payload,
		forces: doc.forces.payload,
		params: doc.params.payload,
		equations: doc.equations.payload
	});
}
function stateFromStore(store) {
	const d = docOf$3(store);
	return d ? stateOf$1(d) : void 0;
}
function openOral(store) {
	return store.all().find((n) => n.type === TYPES$3.oral && !n.payload.answer);
}
function frictionConflict(st) {
	const fr = st.forces.forces.find((f) => f.kind === "friction");
	const mo = st.setup.motion;
	if (!fr || !mo || mo.dir === "rest" || !fr.dir) return void 0;
	if (fr.dir === mo.dir) return {
		fr,
		motionSentence: mo.sentence,
		dir: mo.dir
	};
}
function substitutions(st) {
	const subs = /* @__PURE__ */ new Map();
	for (const f of st.forces.forces) if (f.symbol && f.magnitude) subs.set(f.symbol, f.magnitude);
	for (const l of st.equations.lines) if (l.quantity !== "a" && l.expr.k === "eq" && l.expr.lhs.k === "sym") subs.set(l.expr.lhs.name, l.expr.rhs);
	return subs;
}
function substAll(n, subs) {
	const once = (m) => m.k === "sym" && subs.has(m.name) ? subs.get(m.name) : mapChildren(m, once);
	let cur = n;
	for (let i = 0; i < 4; i++) cur = once(cur);
	return cur;
}
const magOf = (f) => f.symbol ? sym(f.symbol) : f.magnitude ?? sym("W");
function resolve(st) {
	const th = sym(st.setup.surface.angleSym);
	const sgn = st.setup.motion?.dir === "up-slope" ? -1 : 1;
	const along = [];
	const perp = [];
	const signed = (k, x) => k > 0 ? x : neg(x);
	for (const f of st.forces.forces) {
		const M = magOf(f);
		switch (f.dir) {
			case "down-slope":
				along.push(signed(sgn, M));
				break;
			case "up-slope":
				along.push(signed(-sgn, M));
				break;
			case "down":
				along.push(signed(sgn, mul(M, fn("sin", th))));
				perp.push(neg(mul(M, fn("cos", th))));
				break;
			case "up":
				along.push(signed(-sgn, mul(M, fn("sin", th))));
				perp.push(mul(M, fn("cos", th)));
				break;
			case "normal-out":
				perp.push(M);
				break;
			case "normal-in": perp.push(neg(M));
		}
	}
	const tidy = (xs) => [...xs.filter((x) => x.k !== "neg"), ...xs.filter((x) => x.k === "neg")];
	return {
		along: along.length ? add(...tidy(along)) : num$1(0),
		perp: perp.length ? add(...tidy(perp)) : num$1(0),
		n: st.forces.forces.length
	};
}
const orderKey = (prose, sentence, cmd) => {
	if (cmd !== void 0) return cmd;
	const s = prose?.sentences.find((x) => x.n === sentence);
	return s ? s.seq : 0;
};
function sigmaCheck(st, ids, prose) {
	const lines = st.equations.lines;
	const ai = lines.findIndex((l) => l.quantity === "a");
	if (ai < 0) return {
		verdict: "unchecked",
		detail: "There is no equation for the acceleration a yet, so ΣF = ma has nothing to compare with."
	};
	const aLine = lines[ai];
	const fc = frictionConflict(st);
	if (fc) return {
		verdict: "unchecked",
		detail: `Waiting for your answer about friction (sentence ${fc.fr.sentence}) before comparing the diagram with the equations.`
	};
	const mo = st.setup.motion?.dir;
	if (!mo || mo === "rest") return {
		verdict: "unchecked",
		detail: "The direction of motion is not stated, so there is no axis for ΣF = ma."
	};
	const undirected = st.forces.forces.find((f) => !f.dir);
	if (undirected) return {
		verdict: "unchecked",
		detail: `${KIND_NAME[undirected.kind]} has no stated direction, so the forces cannot be resolved.`
	};
	if (aLine.expr.k !== "eq") return {
		verdict: "unchecked",
		detail: "Equation for a is not an equation."
	};
	const aRhs = aLine.expr.rhs;
	const subs = substitutions(st);
	const mass = sym(st.setup.body.mass);
	const { along, perp, n } = resolve(st);
	const predicted = div(substAll(along, subs), mass);
	const student = substAll(aRhs, subs);
	const idx = ai + 1;
	const where = [`${ids.equations}/${aLine.id}`, ids.fbd];
	const r = equivalent(predicted, student);
	if (r.verdict === "unchecked") return {
		verdict: "unchecked",
		detail: "Unchecked (timeout)."
	};
	if (r.verdict === "conflict") {
		const aKey = orderKey(prose, aLine.sentence);
		const missing = st.forces.forces.find((f) => {
			if (!f.symbol || freeSymbols(substAll(aRhs, subs)).has(f.symbol)) return false;
			const without = {
				...st,
				forces: {
					kind: "forces",
					forces: st.forces.forces.filter((x) => x.id !== f.id)
				}
			};
			const alt = equivalent(div(substAll(resolve(without).along, subs), mass), student);
			return alt.verdict === "verified" || alt.verdict === "consistent";
		});
		if (missing?.symbol && orderKey(prose, missing.sentence, missing.commandSeq) > aKey) return {
			verdict: "conflict",
			stale: missing.symbol,
			detail: `Stale: equation ${idx} doesn't include the new force ${missing.symbol}, which the free-body diagram now shows. Dictate the corrected equation; SCRIBE will not change it for you.`,
			where
		};
		return {
			verdict: "conflict",
			detail: `Resolving the ${n} forces of the free-body diagram along the slope gives a = ${toPlain(predicted)}, but equation ${idx} says a = ${toPlain(aRhs)}.`,
			where,
			question: `Which do you mean: should the forces or equation ${idx} change?`
		};
	}
	const normal = st.forces.forces.find((f) => f.kind === "normal");
	let perpText = "";
	if (normal?.magnitude) {
		if (equivalent(substAll(perp, subs), num$1(0)).verdict === "conflict") return {
			verdict: "conflict",
			detail: `Perpendicular to the slope the forces do not balance: ${toPlain(perp)} is not zero when ${normal.symbol} = ${toPlain(normal.magnitude)}.`,
			where: [ids.fbd, `${ids.equations}`],
			question: "Which do you mean?"
		};
		const ni = lines.findIndex((l) => l.quantity === normal.symbol);
		perpText = ` Perpendicular to the slope: ${toPlain(perp)} = 0${ni >= 0 ? `, matching equation ${ni + 1}` : ""}.`;
	}
	const word = r.verdict === "verified" ? "which equals" : "which matches at every probed point (numeric, not a proof)";
	return {
		verdict: r.verdict,
		detail: `Resolving the ${n} forces along the slope: ΣF = ${toPlain(along)} = m a, so a = ${toPlain(predicted)}, ${word} equation ${idx} (symbolic check).${perpText}`,
		where
	};
}
function unitEnv(st) {
	const env = {
		g: ACCEL,
		mu: DIMLESS,
		a: ACCEL,
		t: TIME,
		v: VELOCITY,
		pi: DIMLESS
	};
	env[st.setup.body.mass] = MASS;
	env[st.setup.surface.angleSym] = DIMLESS;
	for (const f of st.forces.forces) if (f.symbol) env[f.symbol] = FORCE;
	return env;
}
function unitsCheck(st) {
	const env = unitEnv(st);
	const lines = st.equations.lines;
	if (!lines.length) return {
		checker: "units.dimensions@1",
		verdict: "unchecked",
		detail: "No equations to check yet."
	};
	const parts = [];
	for (let i = 0; i < lines.length; i++) {
		const r = checkDimensions(lines[i].expr, env);
		if (!r.ok) return {
			checker: "units.dimensions@1",
			verdict: r.unchecked ? "unchecked" : "invalid",
			detail: `Equation ${i + 1}: ${r.detail}`
		};
		parts.push(`${toPlain(lines[i].expr)} [${formatUnit(r.dim)}]`);
	}
	return {
		checker: "units.dimensions@1",
		verdict: "verified",
		detail: `Units balance in all ${lines.length} equations (M/L/T exponent vectors): ${parts.join("; ")}. sin and cos take the dimensionless angle.`
	};
}
function aValue(st) {
	const ai = st.equations.lines.findIndex((l) => l.quantity === "a");
	const env = {};
	const angle = st.setup.surface.angleSym;
	const inputs = [];
	for (const p of st.params.params) {
		env[p.sym] = p.sym === angle && p.unit === "deg" ? p.value * Math.PI / 180 : p.value;
		inputs.push(`${pretty(p.sym)} = ${p.value}${p.unit === "deg" ? "°" : p.unit ? ` ${p.unit}` : ""}`);
	}
	if (ai < 0) return {
		reason: "No equation for the acceleration a yet.",
		idx: 0,
		inputs: inputs.join(", "),
		env
	};
	const line = st.equations.lines[ai];
	if (line.expr.k !== "eq") return {
		reason: "Not an equation.",
		idx: ai + 1,
		inputs: inputs.join(", "),
		env
	};
	const rhs = substAll(line.expr.rhs, substitutions(st));
	const missing = [...freeSymbols(rhs)].filter((s) => !(s in env) && s !== "e" && s !== "pi");
	if (missing.length) return {
		reason: `Not plotted yet: equation ${ai + 1} needs a value for ${missing.map(pretty).join(" and ")}.`,
		idx: ai + 1,
		line,
		inputs: inputs.join(", "),
		env
	};
	const a = evaluate(rhs, env);
	if (!Number.isFinite(a)) return {
		reason: "The acceleration could not be evaluated.",
		idx: ai + 1,
		line,
		inputs: inputs.join(", "),
		env
	};
	return {
		a,
		idx: ai + 1,
		line,
		inputs: inputs.join(", "),
		env
	};
}
const isExam = (store) => !can(store.mode, "consistency_feedback");
function deriveFbd(st, exam = false) {
	const drawn = st.forces.forces.filter((f) => !!f.dir);
	if (!exam) return buildFbd({
		bodyLabel: st.setup.body.label,
		angleSym: st.setup.surface.angleSym,
		forces: drawn
	});
	const su = st.setup;
	const slope = su.surface.sentence !== void 0 || drawn.some((f) => /slope|normal/.test(f.dir));
	return buildFbd({
		bodyLabel: su.body.sentence !== void 0 ? su.body.label : "body",
		angleSym: su.surface.angleStated ? su.surface.angleSym : "",
		forces: drawn,
		statedOnly: true,
		slope
	});
}
const EXAM_GRAPH_REASON = "Not derived in scribe and assessment modes: evaluating your equation and plotting it would be solving, not notation.";
function deriveGraph(st, exam = false) {
	if (exam) return {
		kind: "graph",
		plotted: false,
		reason: EXAM_GRAPH_REASON,
		v0: 0,
		tMax: 5,
		points: []
	};
	const r = aValue(st);
	const base = {
		kind: "graph",
		v0: 0,
		tMax: 5,
		assumedStart: !st.setup.fromRest
	};
	if (r.a === void 0) return {
		...base,
		plotted: false,
		reason: r.reason,
		points: []
	};
	return {
		...base,
		plotted: true,
		a: r.a,
		points: sampleLine(r.a, 0, 5, .5),
		eqLine: r.line?.id,
		inputs: r.inputs
	};
}
const srcText = (sentence, cmd) => cmd !== void 0 ? `command (Layer A #${cmd})` : sentence !== void 0 ? `sentence ${sentence}` : "—";
function statedTable(st) {
	const rows = [];
	const left = new Map(st.params.params.map((p) => [p.sym, p]));
	const row = (symName, meaning, sentence, cmd) => {
		const p = left.get(symName);
		left.delete(symName);
		const value = p ? `${p.value}${p.unit === "deg" ? "°" : p.unit ? ` ${p.unit}` : ""}` : void 0;
		const source = [srcText(sentence, cmd), p ? srcText(p.sentence, p.commandSeq) : "—"].filter((x, i, a) => x !== "—" && a.indexOf(x) === i).join("; ") || "—";
		rows.push({
			sym: pretty(symName),
			meaning,
			unit: "—",
			dim: "—",
			value,
			source
		});
	};
	const su = st.setup;
	if (su.body.massStated) row(su.body.mass, `mass of the ${su.body.label}`, su.body.sentence);
	if (su.surface.angleStated) row(su.surface.angleSym, "angle", su.surface.sentence);
	for (const f of st.forces.forces) row(forceLabel(f), KIND_NAME[f.kind].toLowerCase(), f.sentence ?? f.magSentence, f.commandSeq);
	for (const l of st.equations.lines) if (l.quantity === "a") row("a", "acceleration", l.sentence);
	for (const p of [...left.values()]) row(p.sym, "stated value", p.sentence, p.commandSeq);
	return {
		kind: "table",
		rows
	};
}
function deriveTable(st, exam = false) {
	if (exam) return statedTable(st);
	const rows = [];
	const param = (s) => st.params.params.find((p) => p.sym === s);
	const val = (p) => p ? `${p.value}${p.unit === "deg" ? "°" : p.unit ? ` ${p.unit}` : ""}` : void 0;
	const from = (sentence, p) => [srcText(sentence), p ? `value: ${srcText(p.sentence, p.commandSeq)}` : ""].filter((x) => x && x !== "—").join("; ") || "—";
	const unit = (d, named) => named ? `${named} (${formatUnit(d)})` : formatUnit(d);
	const m = st.setup.body.mass;
	rows.push({
		sym: m,
		meaning: `mass of the ${st.setup.body.label}`,
		unit: "kg",
		dim: formatDim(MASS),
		value: val(param(m)),
		source: from(st.setup.body.sentence, param(m))
	});
	rows.push({
		sym: "g",
		meaning: "acceleration due to gravity",
		unit: "m/s²",
		dim: formatDim(ACCEL),
		value: val(param("g")),
		source: from(st.forces.forces.find((f) => f.kind === "weight")?.sentence, param("g"))
	});
	const th = st.setup.surface.angleSym;
	rows.push({
		sym: pretty(th),
		meaning: "angle of the incline",
		unit: "degrees (dimensionless)",
		dim: formatDim(DIMLESS),
		value: val(param(th)),
		source: from(st.setup.surface.sentence, param(th))
	});
	const fr = st.forces.forces.find((f) => f.kind === "friction");
	rows.push({
		sym: "μ",
		meaning: "coefficient of kinetic friction",
		unit: "none (dimensionless)",
		dim: formatDim(DIMLESS),
		value: val(param("mu")),
		source: from(fr?.magSentence, param("mu"))
	});
	for (const f of st.forces.forces) {
		const label = forceLabel(f);
		rows.push({
			sym: label,
			meaning: `${KIND_NAME[f.kind].toLowerCase()}${f.dir ? `, ${DIR_WORDS[f.dir]}` : ""}`,
			unit: unit(FORCE, "N"),
			dim: formatDim(FORCE),
			value: f.symbol ? val(param(f.symbol)) : void 0,
			source: from(f.sentence ?? f.magSentence, f.symbol ? param(f.symbol) : void 0).replace(/^—$/, srcText(void 0, f.commandSeq))
		});
	}
	const r = aValue(st);
	if (r.line) rows.push({
		sym: "a",
		meaning: `acceleration ${st.setup.motion?.dir === "up-slope" ? "up" : "down"} the slope`,
		unit: "m/s²",
		dim: formatDim(ACCEL),
		value: r.a !== void 0 ? `${fmt2(r.a)} m/s² (computed from equation ${r.idx})` : void 0,
		source: srcText(r.line.sentence)
	});
	rows.push({
		sym: "t",
		meaning: "time (graph axis)",
		unit: "s",
		dim: formatDim(TIME),
		source: "v–t graph"
	});
	rows.push({
		sym: "v",
		meaning: "velocity along the slope (graph axis)",
		unit: "m/s",
		dim: formatDim(VELOCITY),
		source: "v–t graph"
	});
	return {
		kind: "table",
		rows
	};
}
const storeText = (store) => (seq) => store.ledger.get(seq)?.text;
function refs(prose, textOf, sentences, cmds) {
	const out = [];
	const seen = /* @__PURE__ */ new Set();
	const push = (r) => {
		const k = `${r.id}:${r.span.join("-")}`;
		if (!seen.has(k)) {
			seen.add(k);
			out.push(r);
		}
	};
	for (const n of sentences) {
		const s = prose.sentences.find((x) => x.n === n);
		if (s) push({
			id: s.seq,
			span: [...s.span]
		});
	}
	for (const c of cmds) if (c !== void 0 && textOf(c)) push({
		id: c,
		span: [0, textOf(c).length]
	});
	if (!out.length) for (const s of prose.sentences) push({
		id: s.seq,
		span: [...s.span]
	});
	return out;
}
function sourcesFor(st, prose, store) {
	const su = st.setup;
	const setupS = [
		su.body.sentence,
		su.motion?.sentence,
		su.surface.sentence,
		su.fromRest?.sentence,
		...su.assumptions.map((a) => a.sentence)
	];
	const setupC = [su.motion?.commandSeq];
	const forceS = st.forces.forces.flatMap((f) => [f.sentence, f.magSentence]);
	const forceC = [...st.forces.forces.map((f) => f.commandSeq), ...st.forces.commands ?? []];
	const paramS = st.params.params.map((p) => p.sentence);
	const paramC = [...st.params.params.map((p) => p.commandSeq), ...st.params.commands ?? []];
	const eqS = st.equations.lines.map((l) => l.sentence);
	return {
		prose: refs(prose, store, prose.sentences.map((s) => s.n), []),
		setup: refs(prose, store, setupS, setupC),
		forces: refs(prose, store, forceS, forceC),
		params: refs(prose, store, paramS, paramC),
		equations: refs(prose, store, eqS, []),
		fbd: refs(prose, store, [...forceS, ...setupS], [...forceC, ...setupC]),
		graph: refs(prose, store, [
			...eqS,
			...paramS,
			...setupS
		], [...paramC, ...setupC]),
		table: refs(prose, store, [
			...setupS,
			...forceS,
			...paramS,
			...eqS
		], [
			...setupC,
			...forceC,
			...paramC
		])
	};
}
const derive = (key, st, exam) => key === "fbd" ? deriveFbd(st, exam) : key === "graph" ? deriveGraph(st, exam) : deriveTable(st, exam);
const payloadFor = (key, st, prose, exam) => key === "prose" ? prose : key === "setup" ? st.setup : key === "forces" ? st.forces : key === "params" ? st.params : key === "equations" ? st.equations : derive(key, st, exam);
const DEPS = {
	prose: [],
	setup: ["prose"],
	forces: ["prose"],
	params: ["prose"],
	equations: [
		"prose",
		"forces",
		"setup"
	],
	fbd: ["forces", "setup"],
	graph: [
		"equations",
		"params",
		"setup"
	],
	table: [
		"setup",
		"forces",
		"params",
		"equations"
	]
};
const proseTransform = (p) => p.sentences.some((s) => s.src && s.text !== s.src) ? "T1" : "T0";
const roleOf = (key) => key === "setup" || key === "forces" || key === "params" ? "claims" : `projection.${key}`;
const proseLang = (p) => p.lang === "ta" ? {
	source: "ta",
	render: proseTransform(p) === "T1" ? "en" : "ta"
} : void 0;
function planInsert$2(store, prose, st) {
	const ids = Object.fromEntries(Object.keys(NAMES$2).map((k) => [k, newId("n")]));
	const src = sourcesFor(st, prose, storeText(store));
	const order = [
		"prose",
		"equations",
		"fbd",
		"graph",
		"table",
		"setup",
		"forces",
		"params"
	];
	const specs = [];
	for (const key of order) {
		const derived = DERIVED.includes(key);
		const transform = key === "prose" ? proseTransform(prose) : "T1";
		const node = makeNode({
			id: ids[key],
			type: TYPES$3[key],
			role: roleOf(key),
			parent: key === "setup" || key === "forces" || key === "params" ? ids.prose : null,
			payload: payloadFor(key, st, prose, isExam(store)),
			spoken_names: key === "equations" ? eqNames(st.equations.lines.length) : [...NAMES$2[key]],
			derived_from: DEPS[key].map((d) => ids[d]),
			source: {
				utterances: src[key],
				transform
			},
			amber: key === "prose" && prose.sentences.some((s) => s.unread) ? true : void 0
		}, store);
		if (key === "prose") node.lang = proseLang(prose);
		specs.push({
			kind: "insert",
			target: node.id,
			node,
			transform,
			actor: derived ? "system" : "student",
			label: derived ? `derive ${NAMES$2[key][0]}` : `dictate ${NAMES$2[key][0]}`
		});
	}
	return specs;
}
function planUpdate$2(store, doc, prose, st, actorTransform = "T1") {
	const specs = [];
	const exam = isExam(store);
	const src = sourcesFor(st, prose, storeText(store));
	const changed = [];
	for (const key of [
		"prose",
		"setup",
		"forces",
		"params",
		"equations"
	]) {
		const node = doc[key];
		const next = payloadFor(key, st, prose, exam);
		if (same$4(node.payload, next)) continue;
		changed.push(node.id);
		const transform = key === "prose" ? proseTransform(prose) : actorTransform;
		specs.push({
			kind: "replace_subtree",
			target: node.id,
			after: next,
			transform,
			actor: "student",
			label: `update ${NAMES$2[key][0]}`
		});
		if (!same$4(node.source.utterances, src[key])) specs.push({
			kind: "set_attr",
			target: node.id,
			attr: "source",
			after: {
				utterances: src[key],
				transform
			},
			transform,
			actor: "student",
			label: `sources of ${NAMES$2[key][0]}`
		});
		if (key === "prose") {
			const amber = prose.sentences.some((s) => s.unread) ? true : void 0;
			if (!same$4(proseLang(prose), node.lang)) specs.push({
				kind: "set_attr",
				target: node.id,
				attr: "lang",
				after: proseLang(prose),
				transform: "T0",
				actor: "student",
				label: "language of the prose"
			});
			if (amber !== node.amber) specs.push({
				kind: "set_attr",
				target: node.id,
				attr: "amber",
				after: amber,
				transform: "T0",
				actor: "student",
				label: "mark unread words"
			});
		}
		if (key === "equations") {
			const names = eqNames(st.equations.lines.length);
			if (!same$4(node.spoken_names, names)) specs.push({
				kind: "set_attr",
				target: node.id,
				attr: "spoken_names",
				after: names,
				transform: "T0",
				actor: "student",
				label: "name equations"
			});
		}
	}
	const affected = store.downstream(changed);
	const rederived = [];
	for (const key of DERIVED) {
		const node = doc[key];
		if (!affected.includes(node.id)) continue;
		const next = derive(key, st, exam);
		if (!same$4(node.payload, next)) {
			specs.push({
				kind: "replace_subtree",
				target: node.id,
				after: next,
				transform: "T1",
				actor: "system",
				label: `re-derive ${NAMES$2[key][0]}`
			});
			rederived.push(node.id);
		}
		if (!same$4(node.source.utterances, src[key])) specs.push({
			kind: "set_attr",
			target: node.id,
			attr: "source",
			after: {
				utterances: src[key],
				transform: "T1"
			},
			transform: "T1",
			actor: "system",
			label: `sources of ${NAMES$2[key][0]}`
		});
	}
	return {
		specs,
		changed,
		rederived,
		affected
	};
}
function compilePhysics(text, entry, store) {
	const oral = openOral(store);
	if (oral && can(store.mode, "oral_defence")) {
		const feedback = assessAnswer(text);
		return [{
			kind: "replace_subtree",
			target: oral.id,
			after: {
				...oral.payload,
				answer: text.trim(),
				answerSeq: entry.seq,
				feedback
			},
			transform: "T0",
			actor: "student",
			label: "oral defence answer"
		}];
	}
	const doc = docOf$3(store);
	const prose = doc ? clone$3(doc.prose.payload) : emptyProse();
	const st = doc ? stateOf$1(doc) : emptyState();
	addDictation$3(text, entry.seq, prose, st, store.mode);
	return doc ? planUpdate$2(store, doc, prose, st).specs : planInsert$2(store, prose, st);
}
const emptyProse = () => ({
	kind: "prose",
	lang: "en",
	sentences: [],
	glossary: []
});
function addDictation$3(text, seq, prose, st, mode) {
	const statedOnly = !can(mode, "consistency_feedback");
	const translate = can(mode, "translation");
	const located = [];
	for (const { s, start, end } of splitPhysSentences(text)) {
		const n = prose.sentences.length + 1;
		const sent = {
			n,
			text: s,
			seq,
			span: [start, end]
		};
		let en = s;
		if (isTamil(s)) {
			prose.lang = "ta";
			sent.src = s;
			const t = tamilToEnglish(s);
			en = t?.en ?? "";
			if (t && translate) {
				sent.text = t.en;
				for (const h of t.hits) if (!prose.glossary.some((g) => g.ta === h.ta)) prose.glossary.push(h);
			} else if (t) sent.notes = [`Kept in Tamil as typed: translation is off in ${mode} mode.`];
		}
		try {
			const items = en ? extractClaims(en, statedOnly) : [];
			if (!items.length) sent.unread = true;
			located.push(...items.map((i) => ({
				...i,
				n
			})));
		} catch {
			sent.unread = true;
		}
		if (sent.unread) sent.notes = [...sent.notes ?? [], "Kept exactly as typed; no claim found. In the review queue."];
		prose.sentences.push(sent);
	}
	const notes = /* @__PURE__ */ new Map();
	fold(st, located, notes);
	for (const [n, ns] of notes) {
		const s = prose.sentences.find((x) => x.n === n);
		if (s) s.notes = [.../* @__PURE__ */ new Set([...s.notes ?? [], ...ns])];
	}
}
function applyClaimCommand(t, seq, st) {
	const m = t.match(/^add (?:an? )?(?:applied |extra |new )?force(?: ([A-Za-z]))?\s+(up|down) the (?:slope|incline|plane)(?: at the (centre|center|contact(?: surface)?))?$/i);
	if (m) {
		const symbol = (m[1] ?? "F").toUpperCase();
		if (st.forces.forces.some((f) => f.symbol === symbol)) return { refuse: `There is already a force called ${symbol}.` };
		const dir = m[2].toLowerCase() === "up" ? "up-slope" : "down-slope";
		const at = m[3] && /contact/i.test(m[3]) ? "contact" : "centre";
		const id = `f${Math.max(0, ...st.forces.forces.map((f) => parseInt(f.id.slice(1), 10))) + 1}`;
		st.forces.forces.push({
			id,
			kind: "applied",
			symbol,
			dir,
			at,
			atStated: !!m[3] || void 0,
			commandSeq: seq
		});
		st.forces.commands = [...st.forces.commands ?? [], seq];
		return {
			kind: "force",
			symbol,
			dir,
			at
		};
	}
	const ang = t.match(/^(?:make|set|change) the angle(?: theta| θ)?(?: to)? (\d+(?:\.\d+)?) ?(?:degrees?|°)$/i);
	const mu = ang ? null : t.match(/^(?:make|set|change) (?:mu|μ|the coefficient of friction)(?: to)? (\d*\.?\d+)$/i);
	if (!ang && !mu) return void 0;
	const symName = ang ? st.setup.surface.angleSym : "mu";
	const value = parseFloat((ang ?? mu)[1]);
	const p = st.params.params.find((x) => x.sym === symName);
	if (p?.value === value) return { refuse: `${pretty(symName)} is already ${value}.` };
	if (p) Object.assign(p, {
		value,
		commandSeq: seq
	});
	else st.params.params.push({
		sym: symName,
		value,
		unit: ang ? "deg" : "",
		commandSeq: seq
	});
	st.params.commands = [...st.params.commands ?? [], seq];
	return {
		kind: "param",
		sym: symName,
		value
	};
}
function replayDoc(seqs, entry, mode) {
	const prose = emptyProse();
	const st = emptyState();
	for (const seq of [...new Set(seqs)].sort((a, b) => a - b)) {
		const e = entry(seq);
		if (!e) return `it cites Layer A #${seq}, which does not exist`;
		if (e.kind === "dictation") addDictation$3(e.text, seq, prose, st, mode);
		else if (e.kind === "command") {
			const r = applyClaimCommand(normaliseCommand(entryBody(e)), seq, st);
			if (!r || "refuse" in r) return `Layer A #${seq} is not a physics voice edit that applies here`;
		} else return `Layer A #${seq} is neither dictation nor a command`;
	}
	return {
		prose,
		st
	};
}
const eventSeqs = (prose, st) => [
	...prose.sentences.map((s) => s.seq),
	...st.forces.commands ?? [],
	...st.params.commands ?? []
];
const groundPhysics = (key) => (node, ctx) => {
	const byType = (k) => ctx.nodes().find((n) => n.type === TYPES$3[k]);
	const [prose, forces, params] = [
		byType("prose"),
		byType("forces"),
		byType("params")
	];
	if (!prose || !forces || !params) return "the explanation it belongs to is incomplete";
	if (byType(key)?.id !== node.id) return "it duplicates another object of the explanation";
	const r = replayDoc(eventSeqs(prose.payload, {
		forces: forces.payload,
		params: params.payload
	}), ctx.entry, ctx.mode);
	if (typeof r === "string") return r;
	const exam = !can(ctx.mode, "consistency_feedback");
	const ids = new Map(ctx.nodes().map((n) => [n.id, n.type]));
	if (canonical(node.derived_from.map((d) => ids.get(d) ?? d)) !== canonical(DEPS[key].map((d) => TYPES$3[d]))) return "its derived_from edges are not the registered ones";
	return {
		payload: payloadFor(key, r.st, r.prose, exam),
		spoken_names: key === "equations" ? eqNames(r.st.equations.lines.length) : NAMES$2[key],
		role: roleOf(key),
		amber: key === "prose" && r.prose.sentences.some((s) => s.unread),
		lang: key === "prose" ? proseLang(r.prose) : void 0,
		utterances: sourcesFor(r.st, r.prose, (seq) => ctx.entry(seq)?.text)[key]
	};
};
const PHYSICS_GROUNDING = Object.fromEntries(Object.keys(NAMES$2).map((k) => [TYPES$3[k], groundPhysics(k)]));
function recompileForMode$1(store) {
	const doc = docOf$3(store);
	if (!doc) return [];
	const r = replayDoc(eventSeqs(doc.prose.payload, stateOf$1(doc)), (seq) => store.ledger.get(seq), store.mode);
	if (typeof r === "string") return [];
	const plan = planUpdate$2(store, doc, r.prose, r.st);
	for (const key of DERIVED) {
		const next = derive(key, r.st, isExam(store));
		if (plan.specs.some((x) => x.target === doc[key].id && x.kind === "replace_subtree") || same$4(doc[key].payload, next)) continue;
		plan.specs.push({
			kind: "replace_subtree",
			target: doc[key].id,
			after: next,
			transform: "T1",
			actor: "system",
			label: `re-derive ${NAMES$2[key][0]} for ${store.mode} mode`
		});
	}
	return plan.specs;
}
const NOTATION_ONLY$3 = (mode, what) => ({
	checker: "notation.wellformed@1",
	verdict: "unchecked",
	detail: `${what} Content checks are off in ${mode} mode.`
});
function worst$3(checks) {
	const rank = [
		"invalid",
		"conflict",
		"unchecked",
		"consistent",
		"verified"
	];
	return checks.reduce((w, c) => rank.indexOf(c.verdict) < rank.indexOf(w) ? c.verdict : w, "verified");
}
function sentenceList(ns, cmds) {
	const s = [...new Set(ns)].sort((a, b) => a - b);
	const parts = s.length ? [`sentence${s.length > 1 ? "s" : ""} ${s.length > 1 ? `${s.slice(0, -1).join(", ")} and ${s[s.length - 1]}` : s[0]}`] : [];
	if (cmds) parts.push(cmds === 1 ? "a command" : `${cmds} commands`);
	return parts.join(" and ");
}
function proseCheck(prose, st) {
	const checks = [];
	const unread = prose.sentences.filter((s) => s.unread);
	if (unread.length) checks.push({
		checker: "parser@1",
		verdict: "unchecked",
		detail: `Sentence ${unread.map((s) => s.n).join(", ")} kept exactly as typed: no claim was found. It is in the review queue.`
	});
	const lifted = fold(emptyState(), prose.sentences.flatMap(liftSentence));
	const diffs = [];
	const notes = [];
	const mo = st.setup.motion;
	if ((lifted.setup.motion?.dir ?? "") !== (mo?.dir ?? "")) (mo?.commandSeq ? notes : diffs).push("the motion");
	for (const f of st.forces.forces) {
		const lf = lifted.forces.forces.find((x) => x.kind === f.kind && (f.kind !== "applied" || x.symbol === f.symbol));
		if (!lf) {
			if (f.commandSeq) notes.push(`The ${KIND_NAME[f.kind].toLowerCase()} ${f.symbol ?? ""} came from a command (Layer A #${f.commandSeq}), not a sentence.`.replace("  ", " "));
			else diffs.push(KIND_NAME[f.kind].toLowerCase());
		} else if (lf.dir !== f.dir) (f.commandSeq ? notes : diffs).push(`the direction of ${KIND_NAME[f.kind].toLowerCase()}`);
	}
	for (const p of st.params.params) {
		const lp = lifted.params.params.find((x) => x.sym === p.sym);
		if (!lp || lp.value !== p.value) {
			if (p.commandSeq) notes.push(`${lp ? `Sentence ${lp.sentence} gave ${pretty(p.sym)} = ${lp.value}${p.unit === "deg" ? "°" : ""}; you` : "You"} set ${pretty(p.sym)} = ${p.value}${p.unit === "deg" ? "°" : ""} by command (Layer A #${p.commandSeq}).`);
			else diffs.push(`the value of ${pretty(p.sym)}`);
		}
	}
	for (const l of st.equations.lines) {
		const ll = lifted.equations.lines.find((x) => x.quantity === l.quantity);
		if (!ll || !equalAst(ll.expr, l.expr)) diffs.push(`the equation for ${pretty(l.quantity)}`);
	}
	const read = prose.sentences.length - unread.length;
	if (diffs.length) checks.push({
		checker: "prose.lift-vs-claims@1",
		verdict: "unchecked",
		detail: `The sentences and the claim set differ on ${diffs.join(", ")}. Please re-read and confirm.`
	});
	else checks.push({
		checker: "prose.lift-vs-claims@1",
		verdict: "consistent",
		detail: `Each of your ${read} sentence${read === 1 ? "" : "s"} maps to the claim set, and each claim traces back to your words (rule-based lift: heuristic, so at most Consistent).${notes.length ? ` ${notes.join(" ")}` : ""}`
	});
	return checks;
}
function fbdChecks(scene, st, proseId) {
	const checks = [];
	const forces = st.forces.forces;
	const drawn = forces.filter((f) => f.dir);
	const ok = scene.arrows.length === drawn.length && drawn.every((f) => scene.arrows.some((a) => a.claim === f.id && a.dirDeg === dirDeg(f.dir, scene.schematicDeg)));
	const list = sentenceList(drawn.flatMap((f) => f.sentence !== void 0 ? [f.sentence] : []), drawn.filter((f) => f.commandSeq !== void 0).length);
	checks.push(ok ? {
		checker: "fbd.derived-from-claims@1",
		verdict: "verified",
		detail: `Derived from ${drawn.length} force claim${drawn.length === 1 ? "" : "s"} (${list}): one arrow per claim, each pointing the way you said.`
	} : {
		checker: "fbd.derived-from-claims@1",
		verdict: "invalid",
		detail: "The diagram does not match the force claims."
	});
	for (const f of forces.filter((x) => !x.dir)) checks.push({
		checker: "fbd.derived-from-claims@1",
		verdict: "unchecked",
		detail: `${KIND_NAME[f.kind]} (sentence ${f.magSentence ?? "?"}) has no stated direction, so it is not drawn.`
	});
	const fc = frictionConflict(st);
	if (fc) {
		const w = fc.dir === "down-slope" ? "down" : "up";
		const where = [`${proseId}/s${fc.fr.sentence}`, `${proseId}/s${fc.motionSentence}`];
		checks.push({
			checker: "physics.friction-opposes-motion@1",
			verdict: "conflict",
			detail: `Sentence ${fc.fr.sentence} puts friction ${w} the slope, but the block moves ${w} the slope and kinetic friction opposes motion.`,
			question: "Which do you mean?",
			where
		});
	} else {
		const fr = forces.find((f) => f.kind === "friction");
		const mo = st.setup.motion?.dir;
		if (fr?.dir && mo && mo !== "rest" && (fr.dir === "up-slope" || fr.dir === "down-slope")) checks.push({
			checker: "physics.friction-opposes-motion@1",
			verdict: "verified",
			detail: `Friction points ${DIR_WORDS[fr.dir]}, opposite to the motion ${DIR_WORDS[mo]}: kinetic friction opposes motion.`
		});
	}
	return checks;
}
function graphChecks(p, st, ids, prose) {
	if (!p.plotted) return [{
		checker: "graph.slope=a@1",
		verdict: "unchecked",
		detail: p.reason ?? "Not plotted."
	}];
	const checks = [];
	const slope = fitSlope(p.points);
	const r = aValue(st);
	if (r.a === void 0) checks.push({
		checker: "graph.slope=a@1",
		verdict: "unchecked",
		detail: r.reason ?? "No value for a."
	});
	else if (Math.abs(slope - r.a) <= 1e-9 * Math.max(1, Math.abs(r.a))) checks.push({
		checker: "graph.slope=a@1",
		verdict: "verified",
		detail: `Slope recomputed from the ${p.points.length} plotted points: ${fmt2(slope)} m/s². Equation ${r.idx} with ${r.inputs} gives a = ${fmt2(r.a)} m/s². They agree.`
	});
	else checks.push({
		checker: "graph.slope=a@1",
		verdict: "conflict",
		detail: `The graph's slope is ${fmt2(slope)} m/s², but equation ${r.idx} gives a = ${fmt2(r.a)} m/s².`,
		where: [ids.graph, ids.equations],
		question: "Which do you mean?"
	});
	const sg = sigmaCheck(st, ids, prose);
	if (sg.stale) checks.push({
		checker: "dag.upstream-stale@1",
		verdict: "unchecked",
		detail: `Plotted from equation ${r.idx}, which is stale: it doesn't include the new force ${sg.stale} yet.`
	});
	if (p.assumedStart) checks.push({
		checker: "graph.slope=a@1",
		verdict: "unchecked",
		detail: "The starting velocity was not stated; the line starts at v = 0."
	});
	return checks;
}
function validatePhysics(node, store) {
	if (node.type === TYPES$3.oral) return {
		status: "unchecked",
		checks: [{
			checker: "oral.rubric@1",
			verdict: "unchecked",
			detail: "Experimental: rule-based comparison with expected reasoning points. Not a grade and not a verdict."
		}]
	};
	const doc = docOf$3(store);
	if (!doc) return {
		status: "unchecked",
		checks: []
	};
	const st = stateOf$1(doc);
	const prose = doc.prose.payload;
	const mode = store.mode;
	const content = can(mode, "consistency_feedback");
	const ids = {
		equations: doc.equations.id,
		fbd: doc.fbd.id,
		graph: doc.graph.id
	};
	let checks = [];
	switch (node.type) {
		case TYPES$3.prose: {
			const unread = prose.sentences.filter((s) => s.unread);
			if (!content) {
				checks = [NOTATION_ONLY$3(mode, `Your ${prose.sentences.length} sentences are kept as said.`)];
				if (unread.length) checks.push({
					checker: "parser@1",
					verdict: "unchecked",
					detail: `Sentence ${unread.map((s) => s.n).join(", ")} kept exactly as typed. It is in the review queue.`
				});
			} else checks = proseCheck(prose, st);
			break;
		}
		case TYPES$3.equations: {
			const k = st.equations.lines.length;
			if (!content) checks = [NOTATION_ONLY$3(mode, `${k} equation${k === 1 ? "" : "s"}, notation well-formed.`)];
			else {
				const s = sigmaCheck(st, ids, prose);
				checks = [unitsCheck(st), {
					checker: "fbd.vector-sum=ΣF@1",
					verdict: s.verdict,
					detail: s.detail,
					where: s.where,
					question: s.question
				}];
			}
			break;
		}
		case TYPES$3.fbd:
			checks = content ? fbdChecks(node.payload, st, doc.prose.id) : [NOTATION_ONLY$3(mode, "Drawn only from the directions you stated. Arrow placement is schematic.")];
			break;
		case TYPES$3.graph:
			checks = content ? graphChecks(node.payload, st, ids, prose) : [NOTATION_ONLY$3(mode, "No graph is derived.")];
			break;
		case TYPES$3.table:
			checks = [{
				checker: "units.table@1",
				verdict: "unchecked",
				detail: content ? "Reference table derived from the claim set; SI units come from the physics ontology. No checker applies to the table itself." : `Derived from your claims. Content checks are off in ${mode} mode.`
			}];
			break;
		default: checks = [{
			checker: "claims.extract@1",
			verdict: "unchecked",
			detail: "Claims extracted by rules from your sentences (semantic layer)."
		}];
	}
	return {
		status: checks.length ? worst$3(checks) : "unchecked",
		checks
	};
}

// web/src/demos/physicsModule.ts
const cap$3 = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const stripDot = (s) => s.replace(/[.?!]+$/, "");
const VERDICT_WORD = {
	verified: "Verified",
	consistent: "Consistent",
	unchecked: "Not checked",
	conflict: "Conflict",
	invalid: "Invalid"
};
function listWords(xs) {
	if (!xs.length) return "none";
	return xs.length === 1 ? xs[0] : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}
function graphText(p) {
	if (!p.plotted) return `The v–t graph is not plotted. ${p.reason ?? ""}`.trim();
	const last = p.points[p.points.length - 1];
	return `The v–t graph: velocity against time, a straight line from v = ${fmt2(p.v0)} m/s at t = 0 s to v = ${fmt2(last.v)} m/s at t = ${last.t} s. Slope a = ${fmt2(p.a)} m/s².`;
}
function describePhysics(node, level, store) {
	const st = store && stateFromStore(store);
	switch (node.type) {
		case TYPES$3.prose: {
			const p = node.payload;
			const k = p.sentences.length;
			if (level === "structural") return `The prose: ${k} sentences, ${p.sentences.filter((s) => s.unread).length} kept as typed.`;
			return `The prose, ${k} sentence${k === 1 ? "" : "s"}. ${p.sentences.map((s) => `Sentence ${s.n}: ${stripDot(s.text)}.`).join(" ")}`;
		}
		case TYPES$3.equations: return `The equations. ${node.payload.lines.map((l, i) => `Equation ${i + 1}: ${speak(l.expr, level).replace(/,$/, "")}.`).join(" ")}`;
		case TYPES$3.fbd: return describeFbd(node.payload, st?.forces.forces ?? []);
		case TYPES$3.graph: return graphText(node.payload);
		case TYPES$3.table: {
			const rows = node.payload.rows;
			if (level === "brief") return `The variables table, ${rows.length} rows: ${listWords(rows.map((r) => r.sym))}. Say "read the table in detail" for units and values.`;
			const body = rows.map((r) => `${r.sym}: ${r.meaning}; unit ${r.unit}; dimension ${r.dim}${r.value ? `; value ${r.value}` : ""}; from ${r.source}`).join(". ");
			return `The variables table, ${rows.length} rows. ${body}.`;
		}
		case TYPES$3.setup: {
			const s = node.payload;
			return `The setup: ${s.body.sentence !== void 0 ? `a ${s.body.label}` : "body not stated"}${s.body.massStated ? ` of mass ${s.body.mass}` : ""}${s.motion ? `, moving ${DIR_WORDS[s.motion.dir] ?? "nowhere: at rest"}` : ""}. Assumptions: ${s.assumptions.map((a) => stripDot(a.text)).join("; ") || "none"}.`;
		}
		case TYPES$3.forces: return `The forces: ${node.payload.forces.map((x) => `${KIND_NAME[x.kind]} ${x.symbol ?? ""}, ${x.dir ? DIR_WORDS[x.dir] : "no direction stated"}`).join("; ")}.`;
		case TYPES$3.params: return `The parameters: ${node.payload.params.map((p) => `${pretty(p.sym)} = ${p.value}${p.unit === "deg" ? " degrees" : p.unit ? ` ${p.unit}` : ""}`).join(", ") || "none yet"}.`;
		case TYPES$3.oral: {
			const p = node.payload;
			return p.feedback && p.answer ? `Oral defence. Question: ${p.question} ${feedbackText(p.answer, p.feedback)}` : `Oral defence question: ${p.question}`;
		}
	}
	return node.type;
}
function realiseTamil(st) {
	const su = st.setup;
	const out = [];
	out.push(`${TA.mass} ${su.body.mass} உள்ள ${TA.block}, ${TA.angle} ${su.surface.angleSym} உள்ள ${su.motion?.dir === "up-slope" ? TA.up : TA.down}.`);
	for (const f of st.forces.forces) {
		const mag = f.magnitude ? speakTa(f.magnitude) : void 0;
		const dir = f.dir === "up-slope" ? TA.upSlope : f.dir === "down-slope" ? TA.downSlope : f.dir === "down" ? TA.vertDown : TA.perp;
		if (f.kind === "weight") out.push(`${TA.weight} ${mag ?? "m g"} ${TA.vertDown}.`);
		else if (f.kind === "friction") out.push(`${TA.friction} ${dir}${mag ? `, ${mag} க்கு ${TA.equals}` : ""}.`);
		else if (f.kind === "normal") out.push(`${TA.normal} ${f.symbol} ${TA.perp}${mag ? `, ${mag} க்கு ${TA.equals}` : ""}.`);
		else out.push(`${TA.applied} ${f.symbol} ${dir}.`);
	}
	const a = st.equations.lines.find((l) => l.quantity === "a");
	if (a && a.expr.k === "eq") out.push(`${TA.accel} ${speakTa(a.expr.rhs)} க்கு ${TA.equals}.`);
	const ps = st.params.params.map((p) => p.sym === su.surface.angleSym ? `${TA.angle} ${p.value} ${TA.degrees}` : `${p.sym} ${p.value}`);
	if (ps.length) out.push(`${ps.join(", ")}.`);
	return out.join(" ");
}
const lastSeq = (store) => {
	const all = store.ledger.all();
	return all[all.length - 1]?.seq ?? 0;
};
const noDoc$2 = () => ({
	ok: false,
	say: "Dictate the problem first.",
	politeness: "polite",
	kind: "error"
});
const nameOf$1 = (store, id) => store.get(id)?.spoken_names[0] ?? id;
function projectionIds(doc) {
	return PROJECTIONS.map((k) => doc[k].id);
}
function refreshText(store, doc, plan) {
	const proj = projectionIds(doc);
	const re = plan.rederived.filter((id) => proj.includes(id));
	const rc = plan.affected.filter((id) => proj.includes(id) && !re.includes(id));
	return `Re-derived: ${listWords(re.map((id) => nameOf$1(store, id)))}. Re-checked: ${listWords(rc.map((id) => nameOf$1(store, id)))}.`;
}
function physicsCommand(t, engine) {
	const store = engine.store;
	let m;
	if ((m = t.match(/^delete (.+)$/i)) && !/^(everything|all|the whole answer)$/i.test(m[1])) {
		const doc = docOf$3(store);
		const node = engine.resolve(m[1]);
		if (doc && node && Object.values(doc).some((n) => n.id === node.id)) return {
			ok: false,
			say: `${cap$3(node.spoken_names[0])} is linked to the rest of the explanation, so it is not deleted on its own. Say "delete everything" to remove the explanation.`,
			politeness: "polite",
			kind: "error"
		};
	}
	const doc0 = docOf$3(store);
	const st = doc0 ? stateOf$1(doc0) : emptyState();
	const edit = applyClaimCommand(t, lastSeq(store), st);
	if (edit && !doc0) return noDoc$2();
	if (edit && "refuse" in edit) return {
		ok: false,
		say: edit.refuse,
		politeness: "polite",
		kind: "error"
	};
	if (edit && doc0) {
		const plan = planUpdate$2(store, doc0, doc0.prose.payload, st, "T0");
		const change = (ch) => ({
			...ch,
			nodes: plan.changed,
			refreshed: plan.affected
		});
		const practice = can(engine.mode, "consistency_feedback");
		if (edit.kind === "force") {
			const ch = store.apply(plan.specs, `add applied force ${edit.symbol}`);
			const k = store.get(doc0.fbd.id).payload.arrows.length;
			let say = `Added applied force ${edit.symbol}, ${DIR_WORDS[edit.dir]}${!practice && !/ at the /i.test(t) ? "" : edit.at === "centre" ? ", at the centre" : ", at the contact surface"}. The free-body diagram now shows ${k} forces. ${refreshText(store, doc0, plan)}`;
			const c = store.get(doc0.equations.id).validation.checks.find((x) => x.checker.startsWith("fbd.vector-sum"));
			if (practice && c?.verdict === "conflict") say += ` ${c.detail}`;
			return {
				ok: true,
				say,
				politeness: "polite",
				kind: "command",
				change: change(ch)
			};
		}
		const ang = edit.sym === st.setup.surface.angleSym;
		const ch = store.apply(plan.specs, `set ${edit.sym} = ${edit.value}`);
		const proj = projectionIds(doc0);
		const refreshed = proj.filter((id) => (practice ? plan.affected : plan.rederived).includes(id));
		const untouched = proj.filter((id) => !refreshed.includes(id) && !plan.changed.includes(id));
		let say = `${ang ? `Angle ${pretty(edit.sym)}` : "μ"} is now ${edit.value}${ang ? " degrees" : ""}. Refreshed ${refreshed.length} object${refreshed.length === 1 ? "" : "s"} that depend on it: ${listWords(refreshed.map((id) => nameOf$1(store, id)))}. Not affected: ${listWords(untouched.map((id) => nameOf$1(store, id)))}.`;
		const g = store.get(doc0.graph.id).validation.checks.find((c) => c.checker === "graph.slope=a@1");
		if (practice && g) say += ` Graph slope re-checked: ${VERDICT_WORD[g.verdict]}.`;
		return {
			ok: true,
			say,
			politeness: "polite",
			kind: "command",
			change: change(ch)
		};
	}
	if (/^(?:start (?:the |an )?oral defen[cs]e|oral defen[cs]e|ask me (?:a question|about (?:this|it|that|my answer))|test me|defend my answer)$/i.test(t)) {
		requireCap(engine.mode, "oral_defence", "Oral defence");
		const doc = docOf$3(store);
		if (!doc) return noDoc$2();
		const st = stateOf$1(doc);
		if (!(!!st.forces.forces.find((f) => f.kind === "friction") && JSON.stringify(st.equations).includes("\"mu\""))) return {
			ok: false,
			say: "I have no question planned for this answer yet.",
			politeness: "polite",
			kind: "error"
		};
		const seq = lastSeq(store);
		const node = makeNode({
			type: TYPES$3.oral,
			role: "tutoring",
			payload: {
				kind: "oral",
				question: ORAL_QUESTION,
				level: "explain",
				expected: ORAL_POINTS.map(({ id, name }) => ({
					id,
					name
				}))
			},
			spoken_names: [
				"the oral defence",
				"the question",
				"oral defence"
			],
			derived_from: [doc.equations.id, doc.forces.id],
			source: {
				utterances: [{
					id: seq,
					span: [0, store.ledger.get(seq)?.text.length ?? 0]
				}],
				transform: "T4"
			},
			aiTouched: true
		}, store);
		const ch = store.apply([{
			kind: "insert",
			target: node.id,
			node,
			transform: "T4",
			actor: "system",
			label: "oral defence question"
		}], "oral defence question");
		return {
			ok: true,
			say: `Oral defence (Experimental, practice only). ${ORAL_QUESTION} Answer in your own words: type or dictate it.`,
			politeness: "assertive",
			kind: "question",
			change: ch
		};
	}
	if (/^(?:read(?: it| the answer| everything)?(?: back)? in tamil|tamil read-?back|தமிழில் படி.*)$/i.test(t)) {
		requireCap(engine.mode, "translation", "Tamil read-back of the English answer");
		const doc = docOf$3(store);
		if (!doc) return noDoc$2();
		return {
			ok: true,
			say: realiseTamil(stateOf$1(doc)),
			politeness: "polite",
			kind: "command",
			lang: "ta-IN"
		};
	}
}
function physicsDiff(before, after) {
	const keys = [
		"prose",
		"setup",
		"forces",
		"params",
		"equations"
	];
	const of = (ns) => Object.fromEntries(keys.map((k) => [k, ns.find((n) => n.type === TYPES$3[k])]));
	const [b, a] = [of(before), of(after)];
	if (!b.prose || !a.prose) return {
		say: "",
		covers: []
	};
	const covers = keys.flatMap((k) => [a[k].id, b[k].id]);
	const out = [];
	const [ps, qs] = [b.prose.payload.sentences, a.prose.payload.sentences];
	for (const s of qs) {
		const o = ps.find((x) => x.n === s.n);
		if (!o) out.push(`Sentence ${s.n} is new: “${stripDot(s.text)}”.`);
		else if (o.text !== s.text) out.push(`Sentence ${s.n} now reads “${stripDot(s.text)}”.`);
	}
	for (const s of ps) if (!qs.some((x) => x.n === s.n)) out.push(`Sentence ${s.n} (“${stripDot(s.text)}”) is gone.`);
	if (JSON.stringify(b.setup.payload) !== JSON.stringify(a.setup.payload)) out.push(describePhysics(a.setup, "brief", void 0));
	const [pf, qf] = [b.forces.payload.forces, a.forces.payload.forces];
	const force = (f) => `${KIND_NAME[f.kind]}${f.symbol ? ` ${f.symbol}` : ""}`;
	const where = (f) => `${f.dir ? DIR_WORDS[f.dir] : "no direction stated"}${f.magnitude ? `, equal to ${speak(f.magnitude).replace(/,$/, "")}` : ""}`;
	for (const f of qf) {
		const o = pf.find((x) => x.id === f.id);
		if (!o) out.push(`${cap$3(force(f))} is new: ${where(f)}.`);
		else if (where(o) !== where(f) || force(o) !== force(f) || o.at !== f.at) out.push(`${cap$3(force(o))} was ${where(o)} and is now ${where(f)}.`);
	}
	for (const f of pf) if (!qf.some((x) => x.id === f.id)) out.push(`${cap$3(force(f))} is gone.`);
	const val = (p) => `${p.value}${p.unit === "deg" ? " degrees" : p.unit ? ` ${p.unit}` : ""}`;
	const [pv, qv] = [b.params.payload.params, a.params.payload.params];
	for (const p of qv) {
		const o = pv.find((x) => x.sym === p.sym);
		if (!o) out.push(`${pretty(p.sym)} is new: ${val(p)}.`);
		else if (val(o) !== val(p)) out.push(`${pretty(p.sym)} was ${val(o)} and is now ${val(p)}.`);
	}
	for (const p of pv) if (!qv.some((x) => x.sym === p.sym)) out.push(`${pretty(p.sym)} has no value now.`);
	const [pe, qe] = [b.equations.payload.lines, a.equations.payload.lines];
	qe.forEach((l, i) => {
		if (!pe[i]) out.push(`Equation ${i + 1} is new: ${speak(l.expr).replace(/,$/, "")}.`);
		else if (JSON.stringify(pe[i].expr) !== JSON.stringify(l.expr)) out.push(`Equation ${i + 1} now reads: ${speak(l.expr).replace(/,$/, "")}.`);
	});
	if (pe.length > qe.length) out.push(`${pe.length - qe.length} equation${pe.length - qe.length === 1 ? " is" : "s are"} gone.`);
	return {
		say: out.join(" "),
		covers
	};
}
function restatements(prose, fresh) {
	const out = [];
	for (const s of prose.sentences) for (const n of s.notes ?? []) {
		const m = n.match(/^(.*) restated in sentence (\d+)\.$/);
		if (m && fresh.includes(+m[2])) out.push(`Sentence ${m[2]} restates the ${m[1].charAt(0).toLowerCase()}${m[1].slice(1)} from sentence ${s.n}; your earlier words are kept.`);
	}
	return out;
}
function physicsAfterDictation(change, engine) {
	const store = engine.store;
	const oral = change.nodes.map((id) => store.get(id)).find((n) => n?.type === TYPES$3.oral);
	if (oral) {
		const p = oral.payload;
		if (p.answer && p.feedback) return {
			ok: true,
			say: feedbackText(p.answer, p.feedback),
			politeness: "polite",
			kind: "answer",
			change
		};
	}
	const doc = docOf$3(store);
	if (!doc) return void 0;
	const prose = doc.prose.payload;
	const seq = lastSeq(store);
	const fresh = prose.sentences.filter((s) => s.seq === seq);
	const conflict = [
		doc.fbd,
		doc.equations,
		doc.graph,
		doc.prose
	].flatMap((n) => n.validation.checks).find((c) => c.verdict === "conflict");
	if (conflict) return {
		ok: true,
		say: conflict.question ? `${conflict.detail} ${conflict.question}` : conflict.detail,
		politeness: "assertive",
		kind: "question",
		change
	};
	const k = fresh.length;
	const first = prose.sentences.length === k;
	const parts = [];
	parts.push(first ? `Saved ${k} sentence${k === 1 ? "" : "s"} as ${can(engine.mode, "consistency_feedback") ? "5 linked projections: the prose, equations, free-body diagram, v–t graph and variables table" : "the prose, equations, free-body diagram and variables table. No graph or value is computed"}.` : `Saved ${k} sentence${k === 1 ? "" : "s"}.`);
	parts.push(...restatements(prose, fresh.map((s) => s.n)));
	if (fresh.some((s) => s.src && s.text !== s.src)) parts.push("Written in English from your Tamil, using the physics glossary (needs teacher review). Say \"read back in Tamil\" to check it.");
	const unread = fresh.filter((s) => s.unread).map((s) => String(s.n));
	if (unread.length) parts.push(`Sentence ${listWords(unread)} kept as typed (amber) and added to the review queue.`);
	if (can(engine.mode, "consistency_feedback")) {
		const all = [
			doc.prose,
			doc.equations,
			doc.fbd,
			doc.graph
		].flatMap((n) => n.validation.checks);
		const w = (prefix) => {
			const c = all.find((x) => x.checker.startsWith(prefix));
			return c ? VERDICT_WORD[c.verdict] : "not run";
		};
		parts.push(`Checks: units ${w("units.dimensions")}; diagram vs ΣF = ma ${w("fbd.vector-sum")}; graph slope ${w("graph.slope=a")}; prose vs claims ${w("prose.lift-vs-claims")}.`);
	} else parts.push(`Notation checks only in ${engine.mode} mode: no feedback.`);
	return {
		ok: true,
		say: parts.join(" "),
		politeness: "polite",
		kind: "dictation",
		change
	};
}
const physicsModule = {
	id: "physics",
	compile: compilePhysics,
	validatorPrefix: [
		"text.prose",
		"physics.",
		"diagram.fbd",
		"data.graph",
		"data.table",
		"oral."
	],
	validator: validatePhysics,
	describe: describePhysics,
	command: physicsCommand,
	grounding: PHYSICS_GROUNDING,
	onModeChange: recompileForMode$1,
	afterDictation: physicsAfterDictation,
	diff: physicsDiff
};

// web/src/demos/codeTypes.ts
const TYPES$2 = {
	algorithm: "code.algorithm",
	pseudocode: "code.pseudocode",
	python: "code.python",
	flowchart: "code.flowchart",
	raw: "code.raw"
};
const NAMES$1 = {
	algorithm: [
		"the algorithm",
		"the binary search",
		"my algorithm"
	],
	pseudocode: [
		"the pseudocode",
		"pseudocode",
		"the pseudo code"
	],
	python: [
		"the python",
		"the python code",
		"the code",
		"python",
		"code"
	],
	flowchart: [
		"the flowchart",
		"the flow chart",
		"flowchart",
		"the flow diagram"
	],
	raw: ["the unread text"]
};
const clone$2 = (x) => JSON.parse(JSON.stringify(x));

// web/src/demos/codeRender.ts
const CMP_PY = {
	"<": "<",
	"<=": "<=",
	">": ">",
	">=": ">=",
	"==": "==",
	"!=": "!="
};
const CMP_PS = {
	"<": "<",
	"<=": "≤",
	">": ">",
	">=": "≥",
	"==": "=",
	"!=": "≠"
};
const isCmp = (op) => op in CMP_PY;
function prec(e, st) {
	switch (e.k) {
		case "num":
		case "var":
		case "bool":
		case "none":
		case "len": return 9;
		case "index": return 8;
		case "neg": return 7;
		case "not": return 3;
		case "and": return 2;
		case "or": return 1;
		case "bin":
			if (isCmp(e.op)) return 4;
			if (e.op === "+" || e.op === "-") return 5;
			if (e.op === "//") return st === "py" ? 6 : 9;
			return 6;
	}
}
const numText = (v, f) => f && Number.isInteger(v) ? `${v}.0` : String(v);
function printExpr(e, st, min = 0) {
	const p = prec(e, st);
	const s = raw(e, st);
	return p < min ? `(${s})` : s;
}
function raw(e, st) {
	switch (e.k) {
		case "num": return numText(e.v, e.f);
		case "var": return e.name;
		case "bool": return st === "py" ? e.v ? "True" : "False" : e.v ? "true" : "false";
		case "none": return st === "py" ? "None" : "none";
		case "len": return st === "py" ? `len(${printExpr(e.arg, st)})` : `length(${printExpr(e.arg, st)})`;
		case "index": return `${printExpr(e.arr, st, 8)}[${printExpr(e.idx, st)}]`;
		case "neg": return `-${printExpr(e.e, st, 7)}`;
		case "not": return `not ${printExpr(e.e, st, 3)}`;
		case "and": return `${printExpr(e.l, st, 2)} and ${printExpr(e.r, st, 3)}`;
		case "or": return `${printExpr(e.l, st, 1)} or ${printExpr(e.r, st, 2)}`;
		case "bin": {
			if (isCmp(e.op)) return `${printExpr(e.l, st, 5)} ${(st === "py" ? CMP_PY : CMP_PS)[e.op]} ${printExpr(e.r, st, 5)}`;
			if (e.op === "+" || e.op === "-") return `${printExpr(e.l, st, 5)} ${e.op} ${printExpr(e.r, st, 6)}`;
			if (e.op === "//" && st === "ps") return `floor(${printExpr(e.l, st, 6)} / ${printExpr(e.r, st, 7)})`;
			const op = e.op === "%" && st === "ps" ? "mod" : e.op;
			return `${printExpr(e.l, st, 6)} ${op} ${printExpr(e.r, st, 7)}`;
		}
	}
}
const oneLine = (t) => t.replace(/\s+/g, " ").trim();
function renderLines(a, st) {
	const lines = [];
	const push = (depth, text, stmt, role) => lines.push({
		n: lines.length + 1,
		text: `${"    ".repeat(depth)}${text}`,
		stmt,
		role
	});
	const py = st === "py";
	push(0, py ? `def ${a.name}(${a.params.join(", ")}):` : `FUNCTION ${a.name}(${a.params.join(", ")})`, void 0, "header");
	const block = (stmts, depth) => {
		for (const s of stmts) stmt(s, depth);
		if (py && !stmts.some((s) => s.k !== "raw")) push(depth, "pass", void 0, "pass");
	};
	const ifChain = (s, depth, first) => {
		const c = printExpr(s.cond, st);
		push(depth, py ? `${first ? "if" : "elif"} ${c}:` : `${first ? "IF" : "ELSE IF"} ${c} THEN`, s.id, "cond");
		block(s.then, depth + 1);
		if (s.orelse.length === 1 && s.orelse[0].k === "if") ifChain(s.orelse[0], depth, false);
		else if (s.orelse.length) {
			push(depth, py ? "else:" : "ELSE", s.id, "else");
			block(s.orelse, depth + 1);
		}
	};
	const stmt = (s, depth) => {
		switch (s.k) {
			case "assign":
				push(depth, py ? `${s.name} = ${printExpr(s.expr, st)}` : `${s.name} ← ${printExpr(s.expr, st)}`, s.id, "assign");
				break;
			case "return":
				push(depth, py ? `return${s.expr ? ` ${printExpr(s.expr, st)}` : ""}` : `RETURN${s.expr ? ` ${printExpr(s.expr, st)}` : ""}`, s.id, "return");
				break;
			case "raw":
				push(depth, py ? `# UNREAD: ${oneLine(s.text)}` : `UNREAD: ${oneLine(s.text)}`, s.id, "raw");
				break;
			case "while":
				push(depth, py ? `while ${printExpr(s.cond, st)}:` : `WHILE ${printExpr(s.cond, st)} DO`, s.id, "cond");
				block(s.body, depth + 1);
				break;
			case "if": ifChain(s, depth, true);
		}
	};
	block(a.body, 1);
	return lines;
}
const renderPython = (a) => renderLines(a, "py");
const renderPseudo = (a) => renderLines(a, "ps");
function allStmts(body) {
	const out = [];
	const walk = (xs) => {
		for (const s of xs) {
			out.push(s);
			if (s.k === "if") {
				walk(s.then);
				walk(s.orelse);
			}
			if (s.k === "while") walk(s.body);
		}
	};
	walk(body);
	return out;
}
const CHAR_W = 7.4;
const GAP = 34;
const PROC_H = 36;
const DEC_H = 58;
const TERM_H = 34;
const LANE = 22;
const SIDE = 36;
const MARGIN = 26;
const textW = (t) => t.length * CHAR_W;
function sizeOf(kind, text) {
	if (kind === "decision") return {
		w: Math.round(textW(text) * 1.35 + 44),
		h: DEC_H
	};
	if (kind === "start" || kind === "end" || kind === "return") return {
		w: Math.round(Math.max(72, textW(text) + 36)),
		h: TERM_H
	};
	return {
		w: Math.round(Math.max(80, textW(text) + 32)),
		h: PROC_H
	};
}
const r1 = (n) => Math.round(n);
function stmtText(s) {
	switch (s.k) {
		case "assign": return {
			kind: "process",
			text: `${s.name} ← ${printExpr(s.expr, "ps")}`
		};
		case "return": return {
			kind: "return",
			text: `return${s.expr ? ` ${printExpr(s.expr, "ps")}` : ""}`
		};
		case "raw": return {
			kind: "raw",
			text: `unread: ${oneLine(s.text)}`
		};
		case "if": return {
			kind: "decision",
			text: `${printExpr(s.cond, "ps")} ?`
		};
		case "while": return {
			kind: "decision",
			text: `${printExpr(s.cond, "ps")} ?`
		};
	}
}
function mk(ctx, kind, text, stmt, cx, top) {
	const { w, h } = sizeOf(kind, text);
	const n = {
		id: `fc${ctx.nodes.length + 1}`,
		n: ctx.nodes.length + 1,
		kind,
		text,
		stmt,
		x: r1(cx),
		y: r1(top + h / 2),
		w,
		h
	};
	ctx.nodes.push(n);
	return n;
}
function connect(ctx, ex, target, topY) {
	const tx = target.x;
	const ty = r1(topY);
	const busY = r1(topY - GAP / 2);
	let pts;
	if (ex.kind === "side") pts = [
		[ex.x, ex.y],
		[tx, ex.y],
		[tx, ty]
	];
	else if (ex.kind === "lane") pts = [
		[ex.x, ex.y],
		[ex.laneX, ex.y],
		[ex.laneX, busY],
		[tx, busY],
		[tx, ty]
	];
	else pts = ex.x === tx ? [[ex.x, ex.y], [tx, ty]] : [
		[ex.x, ex.y],
		[ex.x, busY],
		[tx, busY],
		[tx, ty]
	];
	ctx.edges.push({
		from: ex.from,
		to: target.id,
		label: ex.label,
		points: pts
	});
}
function placeSeq(ctx, stmts, cx, top, incoming) {
	let exits = incoming;
	let cursor = top;
	let entry = null;
	let left = cx;
	let right = cx;
	let bottom = top;
	for (const s of stmts) {
		const b = placeStmt(ctx, s, cx, cursor);
		for (const ex of exits) connect(ctx, ex, b.entry, cursor);
		exits = b.exits;
		entry = entry ?? b.entry;
		left = Math.min(left, b.left);
		right = Math.max(right, b.right);
		bottom = b.bottom;
		cursor = b.bottom + GAP;
	}
	return {
		entry,
		exits,
		top,
		bottom,
		left,
		right
	};
}
function measure(stmts) {
	const b = placeSeq({
		nodes: [],
		edges: []
	}, stmts, 0, 0, []);
	return {
		l: -b.left,
		r: b.right
	};
}
function placeStmt(ctx, s, cx, top) {
	const { kind, text } = stmtText(s);
	const node = mk(ctx, kind, text, s.id, cx, top);
	const half = node.w / 2;
	const base = {
		entry: node,
		top,
		left: cx - half,
		right: cx + half
	};
	if (s.k === "assign" || s.k === "raw") return {
		...base,
		exits: [{
			kind: "bottom",
			x: node.x,
			y: top + node.h,
			from: node.id
		}],
		bottom: top + node.h
	};
	if (s.k === "return") return {
		...base,
		exits: [],
		bottom: top + node.h
	};
	const dBottom = top + node.h;
	const branchTop = dBottom + GAP;
	const vL = {
		x: node.x - half,
		y: node.y
	};
	const vR = {
		x: node.x + half,
		y: node.y
	};
	if (s.k === "while") {
		const yes = {
			kind: "bottom",
			x: node.x,
			y: dBottom,
			from: node.id,
			label: "yes"
		};
		const body = placeSeq(ctx, s.body, cx, branchTop, [yes]);
		const bl = Math.min(body.left, node.x - half);
		const br = Math.max(body.right, node.x + half);
		const laneL = r1(bl - LANE);
		const laneR = r1(br + LANE);
		const bodyBottom = body.entry ? body.bottom : dBottom;
		const backY = r1(bodyBottom + GAP / 2);
		for (const ex of body.exits) {
			const pts = ex.kind === "lane" ? [
				[ex.x, ex.y],
				[ex.laneX, ex.y],
				[ex.laneX, backY],
				[laneL, backY],
				[laneL, node.y],
				[vL.x, node.y]
			] : [
				[ex.x, ex.y],
				[ex.x, backY],
				[laneL, backY],
				[laneL, node.y],
				[vL.x, node.y]
			];
			ctx.edges.push({
				from: ex.from,
				to: node.id,
				label: ex.label,
				points: pts
			});
		}
		return {
			entry: node,
			top,
			exits: [{
				kind: "lane",
				x: vR.x,
				y: vR.y,
				from: node.id,
				label: "no",
				laneX: laneR
			}],
			bottom: bodyBottom + GAP,
			left: laneL - 4,
			right: laneR + 4
		};
	}
	const hasThen = s.then.length > 0;
	const hasElse = s.orelse.length > 0;
	if (hasThen && hasElse) {
		const mt = measure(s.then);
		const me = measure(s.orelse);
		let a = half + 8;
		let b = half + 8;
		const need = mt.r + SIDE + me.l;
		if (a + b < need) {
			const extra = (need - a - b) / 2;
			a += extra;
			b += extra;
		}
		const lx = r1(cx - a);
		const rx = r1(cx + b);
		const t = placeSeq(ctx, s.then, lx, branchTop, [{
			kind: "side",
			x: vL.x,
			y: vL.y,
			from: node.id,
			label: "yes"
		}]);
		const e = placeSeq(ctx, s.orelse, rx, branchTop, [{
			kind: "side",
			x: vR.x,
			y: vR.y,
			from: node.id,
			label: "no"
		}]);
		return {
			entry: node,
			top,
			exits: [...t.exits, ...e.exits],
			bottom: Math.max(t.bottom, e.bottom),
			left: Math.min(t.left, cx - half),
			right: Math.max(e.right, cx + half)
		};
	}
	const yesDown = hasThen || !hasElse;
	const down = yesDown ? s.then : s.orelse;
	const dl = yesDown ? "yes" : "no";
	const sl = yesDown ? "no" : "yes";
	const blk = placeSeq(ctx, down, cx, branchTop, [{
		kind: "bottom",
		x: node.x,
		y: dBottom,
		from: node.id,
		label: dl
	}]);
	const br = Math.max(blk.right, node.x + half);
	const laneR = r1(br + LANE);
	return {
		entry: node,
		top,
		exits: [...blk.exits, {
			kind: "lane",
			x: vR.x,
			y: vR.y,
			from: node.id,
			label: sl,
			laneX: laneR
		}],
		bottom: blk.entry ? blk.bottom : dBottom,
		left: Math.min(blk.left, node.x - half),
		right: laneR + 4
	};
}
function buildScene(a) {
	const ctx = {
		nodes: [],
		edges: []
	};
	const start = mk(ctx, "start", `Start: ${a.name}(${a.params.join(", ")})`, void 0, 0, 0);
	const body = placeSeq(ctx, a.body, 0, start.h + GAP, [{
		kind: "bottom",
		x: 0,
		y: start.h,
		from: start.id
	}]);
	let bottom = body.entry ? body.bottom : start.h;
	let left = Math.min(body.left, -start.w / 2);
	let right = Math.max(body.right, start.w / 2);
	if (body.exits.length) {
		const endTop = (body.entry ? body.bottom : start.h) + GAP;
		const end = mk(ctx, "end", "End", void 0, 0, endTop);
		for (const ex of body.exits) connect(ctx, ex, end, endTop);
		bottom = endTop + end.h;
		left = Math.min(left, -end.w / 2);
		right = Math.max(right, end.w / 2);
	}
	const dx = r1(MARGIN - left);
	const nodes = ctx.nodes.map((n) => ({
		...n,
		x: n.x + dx,
		y: n.y + MARGIN
	}));
	const edges = ctx.edges.map((e) => ({
		...e,
		points: e.points.map(([x, y]) => [r1(x + dx), r1(y + MARGIN)])
	}));
	return {
		width: r1(right - left + 52),
		height: r1(bottom + 52),
		nodes,
		edges
	};
}
function describeScene(scene, level = "brief") {
	const decisions = scene.nodes.filter((n) => n.kind === "decision").length;
	const head = `Flowchart with ${scene.nodes.length} boxes and ${scene.edges.length} arrows, ${decisions} decision${decisions === 1 ? "" : "s"}.`;
	if (level === "structural") return head;
	const num = (id) => scene.nodes.find((n) => n.id === id).n;
	const kindWord = {
		start: "start",
		end: "end",
		process: "step",
		decision: "decision",
		return: "return",
		raw: "unread words"
	};
	return `${head} ${scene.nodes.map((n) => {
		const out = scene.edges.filter((e) => e.from === n.id);
		let tail;
		if (n.kind === "decision") {
			const yes = out.find((e) => e.label === "yes");
			const no = out.find((e) => e.label === "no");
			tail = `yes goes to box ${yes ? num(yes.to) : "none"}, no goes to box ${no ? num(no.to) : "none"}`;
		} else if (n.kind === "return") tail = "the function ends here";
		else if (n.kind === "end") tail = "the function ends here";
		else tail = out.length ? `then box ${num(out[0].to)}` : "nothing follows";
		return `Box ${n.n}, ${kindWord[n.kind]}: ${n.text}; ${tail}.`;
	}).join(" ")}`;
}

// web/src/demos/codeParse.ts
var SyntaxErr = class extends Error {
	line;
	constructor(line, message) {
		super(message);
		this.line = line;
	}
};
function canon(e) {
	switch (e.k) {
		case "num": return e.f ? `${e.v}f` : String(e.v);
		case "var": return e.name;
		case "bool": return e.v ? "T" : "F";
		case "none": return "None";
		case "bin": return `(${e.op} ${canon(e.l)} ${canon(e.r)})`;
		case "neg": return `(neg ${canon(e.e)})`;
		case "not": return `(not ${canon(e.e)})`;
		case "and": return `(and ${canon(e.l)} ${canon(e.r)})`;
		case "or": return `(or ${canon(e.l)} ${canon(e.r)})`;
		case "index": return `(idx ${canon(e.arr)} ${canon(e.idx)})`;
		case "len": return `(len ${canon(e.arg)})`;
	}
}
const NAME = /^[A-Za-z_][A-Za-z0-9_]*/;
const NUM = /^\d+(?:\.\d+)?/;
function lex(src, line, ops) {
	const out = [];
	let i = 0;
	const sorted = [...ops].sort((a, b) => b.length - a.length);
	while (i < src.length) {
		const rest = src.slice(i);
		if (/^\s/.test(rest)) {
			i++;
			continue;
		}
		let m;
		if (m = rest.match(NUM)) {
			out.push({
				t: m[0],
				k: "num"
			});
			i += m[0].length;
			continue;
		}
		if (m = rest.match(NAME)) {
			out.push({
				t: m[0],
				k: "name"
			});
			i += m[0].length;
			continue;
		}
		const op = sorted.find((o) => rest.startsWith(o));
		if (!op) throw new SyntaxErr(line, `unexpected character "${rest[0]}"`);
		out.push({
			t: op,
			k: "op"
		});
		i += op.length;
	}
	return out;
}
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k) ? o[k] : void 0;
var ExprParser = class {
	toks;
	line;
	d;
	i = 0;
	constructor(toks, line, d) {
		this.toks = toks;
		this.line = line;
		this.d = d;
	}
	peek = () => this.toks[this.i];
	isOp = (t) => this.peek()?.k === "op" && this.peek().t === t;
	isWord = (t) => this.peek()?.k === "name" && this.peek().t === t;
	fail(msg) {
		throw new SyntaxErr(this.line, msg);
	}
	expectOp(t) {
		if (!this.isOp(t)) this.fail(`expected "${t}"`);
		this.i++;
	}
	done = () => this.i >= this.toks.length;
	parse() {
		const e = this.or();
		if (!this.done()) this.fail(`unexpected "${this.peek().t}"`);
		return e;
	}
	or() {
		let l = this.and();
		while (this.isWord(this.d.words.or)) {
			this.i++;
			l = {
				k: "or",
				l,
				r: this.and()
			};
		}
		return l;
	}
	and() {
		let l = this.not();
		while (this.isWord(this.d.words.and)) {
			this.i++;
			l = {
				k: "and",
				l,
				r: this.not()
			};
		}
		return l;
	}
	not() {
		if (this.isWord(this.d.words.not)) {
			this.i++;
			return {
				k: "not",
				e: this.not()
			};
		}
		return this.cmp();
	}
	cmp() {
		const l = this.add();
		const p = this.peek();
		if (p && p.k === "op" && own(this.d.cmp, p.t)) {
			this.i++;
			const r = this.add();
			const q = this.peek();
			if (q && q.k === "op" && own(this.d.cmp, q.t)) this.fail("chained comparisons are not supported");
			return {
				k: "bin",
				op: own(this.d.cmp, p.t),
				l,
				r
			};
		}
		return l;
	}
	add() {
		let l = this.mul();
		for (;;) {
			const p = this.peek();
			if (p?.k === "op" && (p.t === "+" || p.t === "-")) {
				this.i++;
				l = {
					k: "bin",
					op: p.t,
					l,
					r: this.mul()
				};
			} else return l;
		}
	}
	mul() {
		let l = this.unary();
		for (;;) {
			const p = this.peek();
			const op = p && (p.k === "op" || p.k === "name") ? own(this.d.mul, p.t) : void 0;
			if (op) {
				this.i++;
				l = {
					k: "bin",
					op,
					l,
					r: this.unary()
				};
			} else return l;
		}
	}
	unary() {
		if (this.isOp("-")) {
			this.i++;
			return {
				k: "neg",
				e: this.unary()
			};
		}
		return this.postfix();
	}
	postfix() {
		let e = this.primary();
		while (this.isOp("[")) {
			this.i++;
			const idx = this.or();
			this.expectOp("]");
			e = {
				k: "index",
				arr: e,
				idx
			};
		}
		return e;
	}
	primary() {
		const p = this.peek();
		if (!p) this.fail("the expression ends too early");
		if (p.k === "num") {
			this.i++;
			return p.t.includes(".") ? {
				k: "num",
				v: parseFloat(p.t),
				f: true
			} : {
				k: "num",
				v: parseInt(p.t, 10)
			};
		}
		if (p.k === "op" && p.t === "(") {
			this.i++;
			const e = this.or();
			this.expectOp(")");
			return e;
		}
		const special = this.d.atom(this);
		if (special) return special;
		if (p.k === "name") {
			if (this.d.reserved.has(p.t)) this.fail(`"${p.t}" cannot be used here`);
			this.i++;
			return {
				k: "var",
				name: p.t
			};
		}
		return this.fail(`unexpected "${p.t}"`);
	}
};
const PY_RESERVED = /* @__PURE__ */ new Set([
	"and",
	"or",
	"not",
	"if",
	"elif",
	"else",
	"while",
	"return",
	"def",
	"pass",
	"for",
	"in",
	"is",
	"True",
	"False",
	"None",
	"lambda",
	"class",
	"import"
]);
const PY = {
	ops: [
		"//",
		"==",
		"!=",
		"<=",
		">=",
		"<",
		">",
		"+",
		"-",
		"*",
		"/",
		"%",
		"(",
		")",
		"[",
		"]",
		","
	],
	cmp: {
		"==": "==",
		"!=": "!=",
		"<": "<",
		"<=": "<=",
		">": ">",
		">=": ">="
	},
	mul: {
		"*": "*",
		"/": "/",
		"//": "//",
		"%": "%"
	},
	words: {
		and: "and",
		or: "or",
		not: "not"
	},
	reserved: PY_RESERVED,
	atom(p) {
		const t = p.peek();
		if (t.k !== "name") return void 0;
		if (t.t === "True" || t.t === "False") {
			p.i++;
			return {
				k: "bool",
				v: t.t === "True"
			};
		}
		if (t.t === "None") {
			p.i++;
			return { k: "none" };
		}
		const next = p.toks[p.i + 1];
		if (next?.k === "op" && next.t === "(") {
			if (t.t !== "len") p.fail(`only len() can be called in this subset, not ${t.t}()`);
			p.i += 2;
			const arg = p.or();
			p.expectOp(")");
			return {
				k: "len",
				arg
			};
		}
	}
};
function parsePyExpr(src, line = 0) {
	return new ExprParser(lex(src, line, PY.ops), line, PY).parse();
}
function parsePython(lines) {
	const logical = [];
	lines.forEach((l, idx) => {
		const line = idx + 1;
		if (/\t/.test(l.text.match(/^\s*/)[0])) throw new SyntaxErr(line, "tabs are not supported, use spaces");
		const trimmed = l.text.trim();
		if (!trimmed) return;
		const indent = l.text.length - l.text.trimStart().length;
		if (trimmed.startsWith("#")) {
			const m = trimmed.match(/^#\s*UNREAD:\s?(.*)$/);
			if (m) logical.push({
				indent,
				text: `#UNREAD ${m[1]}`,
				line
			});
			return;
		}
		const noComment = trimmed.replace(/\s+#.*$/, "");
		logical.push({
			indent,
			text: noComment,
			line
		});
	});
	if (!logical.length) throw new SyntaxErr(1, "there is no code");
	const head = logical[0];
	const hm = head.text.match(/^def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*:$/);
	if (!hm || head.indent !== 0) throw new SyntaxErr(head.line, "the first line must be a def with a colon at the end");
	const params = hm[2].trim() ? hm[2].split(",").map((s) => s.trim()) : [];
	for (const p of params) if (!NAME.test(p) || p.match(NAME)[0] !== p || PY_RESERVED.has(p)) throw new SyntaxErr(head.line, `"${p}" is not a parameter name`);
	let pos = 1;
	const block = (indent) => {
		const out = [];
		while (pos < logical.length) {
			const l = logical[pos];
			if (l.indent < indent) break;
			if (l.indent > indent) throw new SyntaxErr(l.line, "unexpected indent");
			out.push(statement(indent));
		}
		return out;
	};
	const body = (parentIndent, header) => {
		const nxt = logical[pos];
		if (!nxt || nxt.indent <= parentIndent) throw new SyntaxErr(header.line, "this line needs an indented block under it");
		return block(nxt.indent);
	};
	const cond = (text, l) => parsePyExpr(text, l.line);
	const statement = (indent) => {
		const l = logical[pos++];
		const t = l.text;
		let m;
		if (m = t.match(/^#UNREAD (.*)$/)) return {
			k: "raw",
			text: m[1],
			line: l.line
		};
		if (m = t.match(/^while\s+(.+):$/)) return {
			k: "while",
			cond: cond(m[1], l),
			body: body(indent, l),
			line: l.line
		};
		if (m = t.match(/^if\s+(.+):$/)) return ifChain(indent, l, m[1]);
		if (/^(elif\s.*|else\s*):$/.test(t)) throw new SyntaxErr(l.line, `"${t.split(/[\s:]/)[0]}" has no "if" before it`);
		if (t === "pass") return {
			k: "pass",
			line: l.line
		};
		if (m = t.match(/^return(?:\s+(.+))?$/)) return {
			k: "return",
			expr: m[1] ? parsePyExpr(m[1], l.line) : void 0,
			line: l.line
		};
		if ((m = t.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*(\+=|-=|\*=|\/\/=|\/=|%=|=)\s*(.+)$/)) && !/^=/.test(m[3])) {
			if (PY_RESERVED.has(m[1])) throw new SyntaxErr(l.line, `"${m[1]}" cannot be assigned to`);
			const rhs = parsePyExpr(m[3], l.line);
			if (m[2] === "=") return {
				k: "assign",
				name: m[1],
				expr: rhs,
				line: l.line
			};
			const op = m[2].slice(0, -1);
			return {
				k: "assign",
				name: m[1],
				expr: {
					k: "bin",
					op,
					l: {
						k: "var",
						name: m[1]
					},
					r: rhs
				},
				line: l.line
			};
		}
		throw new SyntaxErr(l.line, `this subset cannot read "${t}"`);
	};
	const ifChain = (indent, l, condText) => {
		const then = body(indent, l);
		let orelse = [];
		const nxt = logical[pos];
		if (nxt && nxt.indent === indent) {
			let m;
			if (m = nxt.text.match(/^elif\s+(.+):$/)) {
				pos++;
				orelse = [ifChain(indent, nxt, m[1])];
			} else if (/^else\s*:$/.test(nxt.text)) {
				pos++;
				orelse = body(indent, nxt);
			}
		}
		return {
			k: "if",
			cond: cond(condText, l),
			then,
			orelse,
			line: l.line
		};
	};
	const first = logical[1];
	if (first && first.indent <= 0) throw new SyntaxErr(first.line, "the function body must be indented");
	const stmts = first ? block(first.indent) : [];
	if (pos < logical.length) throw new SyntaxErr(logical[pos].line, "unexpected indentation");
	return {
		name: hm[1],
		params,
		body: stmts,
		headerLine: head.line
	};
}
const PS = {
	ops: [
		"←",
		"≤",
		"≥",
		"≠",
		"=",
		"<",
		">",
		"+",
		"-",
		"*",
		"/",
		"(",
		")",
		"[",
		"]",
		","
	],
	cmp: {
		"=": "==",
		"≠": "!=",
		"<": "<",
		"≤": "<=",
		">": ">",
		"≥": ">="
	},
	mul: {
		"*": "*",
		"/": "/",
		mod: "%"
	},
	words: {
		and: "and",
		or: "or",
		not: "not"
	},
	reserved: /* @__PURE__ */ new Set([
		"and",
		"or",
		"not",
		"mod",
		"floor",
		"length",
		"true",
		"false",
		"none",
		"IF",
		"THEN",
		"ELSE",
		"WHILE",
		"DO",
		"RETURN",
		"FUNCTION",
		"UNREAD"
	]),
	atom(p) {
		const t = p.peek();
		if (t.k !== "name") return void 0;
		if (t.t === "true" || t.t === "false") {
			p.i++;
			return {
				k: "bool",
				v: t.t === "true"
			};
		}
		if (t.t === "none") {
			p.i++;
			return { k: "none" };
		}
		if (t.t === "length" || t.t === "floor") {
			p.i++;
			p.expectOp("(");
			const arg = p.or();
			p.expectOp(")");
			if (t.t === "length") return {
				k: "len",
				arg
			};
			if (arg.k === "bin" && arg.op === "/") return {
				k: "bin",
				op: "//",
				l: arg.l,
				r: arg.r
			};
			return p.fail("floor() needs a division inside it");
		}
	}
};
function parsePseudoExpr(src, line = 0) {
	return new ExprParser(lex(src, line, PS.ops), line, PS).parse();
}
const VIEW_WORD = {
	pseudocode: "pseudocode line",
	python: "Python line",
	flowchart: "flowchart box"
};
const headerLabel = (name, params) => `start ${name}(${params.join(",")})`;
const assignLabel = (name, e) => `assign ${name} := ${canon(e)}`;
const returnLabel = (e) => `return ${e ? canon(e) : ""}`.trim();
const condLabel = (e) => `cond ${canon(e)}`;
const rawLabel = (t) => `raw ${oneLine(t)}`;
function treeToCfg(view, head, body) {
	const nodes = [];
	const edges = [];
	const add = (label, text, n) => {
		const id = `${view[0]}${nodes.length}`;
		nodes.push({
			id,
			label,
			text: text.trim(),
			loc: `${VIEW_WORD[view]} ${n}`,
			n
		});
		return id;
	};
	const start = add(head.label, head.text, head.n);
	const end = add("end", "the end of the function", head.n);
	const build = (stmts, follow) => {
		let entry = follow;
		for (let i = stmts.length - 1; i >= 0; i--) {
			const s = stmts[i];
			if (s.kind === "return") entry = add(s.label, s.text, s.n);
			else if (s.kind === "assign" || s.kind === "raw") {
				const n = add(s.label, s.text, s.n);
				edges.push({
					from: n,
					to: entry,
					kind: "next"
				});
				entry = n;
			} else if (s.kind === "if") {
				const n = add(s.label, s.text, s.n);
				const t = build(s.then ?? [], entry);
				const e = s.orelse?.length ? build(s.orelse, entry) : entry;
				edges.push({
					from: n,
					to: t,
					kind: "yes"
				}, {
					from: n,
					to: e,
					kind: "no"
				});
				entry = n;
			} else {
				const n = add(s.label, s.text, s.n);
				const b = build(s.then ?? [], n);
				edges.push({
					from: n,
					to: b,
					kind: "yes"
				}, {
					from: n,
					to: entry,
					kind: "no"
				});
				entry = n;
			}
		}
		return entry;
	};
	edges.push({
		from: start,
		to: build(body, end),
		kind: "next"
	});
	return {
		view,
		start,
		nodes,
		edges
	};
}
function pyToCfg(p, lines) {
	const txt = (n) => lines[n - 1]?.text ?? "";
	const conv = (xs) => {
		const out = [];
		for (const s of xs) {
			if (s.k === "pass") continue;
			if (s.k === "assign") out.push({
				kind: "assign",
				label: assignLabel(s.name, s.expr),
				text: txt(s.line),
				n: s.line
			});
			else if (s.k === "return") out.push({
				kind: "return",
				label: returnLabel(s.expr),
				text: txt(s.line),
				n: s.line
			});
			else if (s.k === "raw") out.push({
				kind: "raw",
				label: rawLabel(s.text),
				text: txt(s.line),
				n: s.line
			});
			else if (s.k === "if") out.push({
				kind: "if",
				label: condLabel(s.cond),
				text: txt(s.line),
				n: s.line,
				then: conv(s.then),
				orelse: conv(s.orelse)
			});
			else out.push({
				kind: "while",
				label: condLabel(s.cond),
				text: txt(s.line),
				n: s.line,
				then: conv(s.body)
			});
		}
		return out;
	};
	return treeToCfg("python", {
		label: headerLabel(p.name, p.params),
		text: txt(p.headerLine),
		n: p.headerLine
	}, conv(p.body));
}
function pseudoToCfg(lines) {
	const logical = lines.map((l, i) => ({
		indent: l.text.length - l.text.trimStart().length,
		text: l.text.trim(),
		line: i + 1
	})).filter((l) => l.text);
	const head = logical[0];
	const hm = head?.text.match(/^FUNCTION\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)$/);
	if (!head || !hm || head.indent !== 0) throw new SyntaxErr(head?.line ?? 1, "the first line must be FUNCTION name(inputs)");
	const params = hm[2].trim() ? hm[2].split(",").map((s) => s.trim()) : [];
	let pos = 1;
	const block = (indent) => {
		const out = [];
		while (pos < logical.length) {
			const l = logical[pos];
			if (l.indent < indent) break;
			if (l.indent > indent) throw new SyntaxErr(l.line, "unexpected indent");
			out.push(statement(indent));
		}
		return out;
	};
	const body = (parentIndent) => {
		const nxt = logical[pos];
		if (!nxt || nxt.indent <= parentIndent) return [];
		return block(nxt.indent);
	};
	const ifChain = (indent, l, condText) => {
		const then = body(indent);
		let orelse = [];
		const nxt = logical[pos];
		if (nxt && nxt.indent === indent) {
			let m;
			if (m = nxt.text.match(/^ELSE IF\s+(.+)\s+THEN$/)) {
				pos++;
				orelse = [ifChain(indent, nxt, m[1])];
			} else if (nxt.text === "ELSE") {
				pos++;
				orelse = body(indent);
			}
		}
		return {
			kind: "if",
			label: condLabel(parsePseudoExpr(condText, l.line)),
			text: l.text,
			n: l.line,
			then,
			orelse
		};
	};
	const statement = (indent) => {
		const l = logical[pos++];
		const t = l.text;
		let m;
		if (m = t.match(/^UNREAD:\s?(.*)$/)) return {
			kind: "raw",
			label: rawLabel(m[1]),
			text: t,
			n: l.line
		};
		if (m = t.match(/^WHILE\s+(.+)\s+DO$/)) return {
			kind: "while",
			label: condLabel(parsePseudoExpr(m[1], l.line)),
			text: t,
			n: l.line,
			then: body(indent)
		};
		if (m = t.match(/^IF\s+(.+)\s+THEN$/)) return ifChain(indent, l, m[1]);
		if (/^(ELSE IF\s.*|ELSE)$/.test(t)) throw new SyntaxErr(l.line, "ELSE has no IF before it");
		if (m = t.match(/^RETURN(?:\s+(.+))?$/)) return {
			kind: "return",
			label: returnLabel(m[1] ? parsePseudoExpr(m[1], l.line) : void 0),
			text: t,
			n: l.line
		};
		if (m = t.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*←\s*(.+)$/)) return {
			kind: "assign",
			label: assignLabel(m[1], parsePseudoExpr(m[2], l.line)),
			text: t,
			n: l.line
		};
		throw new SyntaxErr(l.line, `cannot read "${t}"`);
	};
	const first = logical[1];
	const stmts = first ? block(first.indent) : [];
	if (pos < logical.length) throw new SyntaxErr(logical[pos].line, "unexpected indentation");
	return treeToCfg("pseudocode", {
		label: headerLabel(hm[1], params),
		text: head.text,
		n: head.line
	}, stmts);
}
function sceneToCfg(scene) {
	const nodes = [];
	let start = "";
	for (const b of scene.nodes) {
		let label;
		const t = b.text;
		if (b.kind === "start") {
			const m = t.match(/^Start:\s*([A-Za-z_][A-Za-z0-9_]*)\((.*)\)$/);
			if (!m) throw new SyntaxErr(b.n, `box ${b.n}: cannot read the start box "${t}"`);
			label = headerLabel(m[1], m[2].trim() ? m[2].split(",").map((s) => s.trim()) : []);
			start = b.id;
		} else if (b.kind === "end") label = "end";
		else if (b.kind === "decision") label = condLabel(parsePseudoExpr(t.replace(/\s*\?$/, ""), b.n));
		else if (b.kind === "return") {
			const m = t.match(/^return(?:\s+(.+))?$/);
			if (!m) throw new SyntaxErr(b.n, `box ${b.n}: cannot read "${t}"`);
			label = returnLabel(m[1] ? parsePseudoExpr(m[1], b.n) : void 0);
		} else if (b.kind === "raw") label = rawLabel(t.replace(/^unread:\s?/, ""));
		else {
			const m = t.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*←\s*(.+)$/);
			if (!m) throw new SyntaxErr(b.n, `box ${b.n}: cannot read "${t}"`);
			label = assignLabel(m[1], parsePseudoExpr(m[2], b.n));
		}
		nodes.push({
			id: b.id,
			label,
			text: t,
			loc: `${VIEW_WORD.flowchart} ${b.n}`,
			n: b.n
		});
	}
	if (!start) throw new SyntaxErr(1, "the flowchart has no start box");
	return {
		view: "flowchart",
		start,
		nodes,
		edges: scene.edges.map((e) => ({
			from: e.from,
			to: e.to,
			kind: e.label ?? "next"
		}))
	};
}
const ORDER = [
	"next",
	"yes",
	"no"
];
function reachable(g) {
	const seen = /* @__PURE__ */ new Set([g.start]);
	const stack = [g.start];
	while (stack.length) {
		const cur = stack.pop();
		for (const e of g.edges) if (e.from === cur && !seen.has(e.to)) {
			seen.add(e.to);
			stack.push(e.to);
		}
	}
	return seen;
}
function compareCfg(A, B) {
	const na = new Map(A.nodes.map((n) => [n.id, n]));
	const nb = new Map(B.nodes.map((n) => [n.id, n]));
	const outs = (g, id) => g.edges.filter((e) => e.from === id).sort((x, y) => ORDER.indexOf(x.kind) - ORDER.indexOf(y.kind));
	const fwd = /* @__PURE__ */ new Map();
	const rev = /* @__PURE__ */ new Map();
	const out = [];
	const visit = (a, b, via) => {
		if (fwd.has(a) || rev.has(b)) {
			if (fwd.get(a) !== b || rev.get(b) !== a) out.push({
				kind: "join",
				a: na.get(a),
				b: nb.get(b),
				via
			});
			return;
		}
		fwd.set(a, b);
		rev.set(b, a);
		const A1 = na.get(a);
		const B1 = nb.get(b);
		if (A1.label !== B1.label) {
			out.push({
				kind: "label",
				a: A1,
				b: B1,
				via
			});
			return;
		}
		const oa = outs(A, a);
		const ob = outs(B, b);
		if (oa.map((e) => e.kind).join() !== ob.map((e) => e.kind).join()) {
			out.push({
				kind: "edges",
				a: A1,
				b: B1,
				via,
				extra: `${oa.map((e) => e.kind).join("/") || "no exit"} against ${ob.map((e) => e.kind).join("/") || "no exit"}`
			});
			return;
		}
		oa.forEach((e, i) => visit(e.to, ob[i].to, {
			kind: e.kind,
			fromA: A1,
			fromB: B1
		}));
	};
	visit(A.start, B.start);
	const ra = reachable(A);
	const rb = reachable(B);
	const ua = A.nodes.filter((n) => !ra.has(n.id) && n.label !== "end");
	const ub = B.nodes.filter((n) => !rb.has(n.id) && n.label !== "end");
	if (ua.map((n) => n.label).sort().join("|") !== ub.map((n) => n.label).sort().join("|")) out.push({
		kind: "unreachable",
		a: ua[0],
		b: ub[0],
		extra: `${ua.length} against ${ub.length} statements that no path reaches`
	});
	return out;
}
const VIEW_NAME = {
	pseudocode: "the pseudocode",
	python: "the Python",
	flowchart: "the flowchart"
};
function mismatchText(m, A, B) {
	const q = (n) => n ? `${n.loc} "${n.text}"` : "nothing";
	const where = [m.a?.loc, m.b?.loc].filter((x) => !!x);
	const via = m.via && m.via.kind !== "next" ? `Following the ${m.via.kind} arrow from ${q(m.via.fromA)} (${A}) and ${q(m.via.fromB)} (${B}): ` : "";
	const sentence = (s) => via ? `${via}${s}` : s.charAt(0).toUpperCase() + s.slice(1);
	switch (m.kind) {
		case "label": return {
			detail: sentence(`${VIEW_NAME[A]} has ${q(m.a)} where ${VIEW_NAME[B]} has ${q(m.b)}.`),
			where
		};
		case "edges": return {
			detail: sentence(`${q(m.a)} (${A}) and ${q(m.b)} (${B}) leave differently: ${m.extra}.`),
			where
		};
		case "join": return {
			detail: sentence(`the paths rejoin differently: ${q(m.a)} (${A}) and ${q(m.b)} (${B}) do not correspond.`),
			where
		};
		case "unreachable": return {
			detail: `${VIEW_NAME[A].replace(/^the/, "The")} and ${VIEW_NAME[B]} disagree about statements that no path reaches (${m.extra}).`,
			where
		};
	}
}
function readViews(pseudo, py, scene) {
	const cfgs = {};
	const errors = [];
	let prog;
	const run = (view, f) => {
		try {
			return f();
		} catch (e) {
			if (e instanceof SyntaxErr) {
				errors.push({
					view,
					line: e.line,
					message: e.message
				});
				return;
			}
			throw e;
		}
	};
	run("pseudocode", () => cfgs.pseudocode = pseudoToCfg(pseudo));
	prog = run("python", () => parsePython(py));
	if (prog) cfgs.python = pyToCfg(prog, py);
	run("flowchart", () => cfgs.flowchart = sceneToCfg(scene));
	return {
		cfgs,
		errors,
		py: prog
	};
}

// web/src/demos/codeRun.ts
var PyFloat = class {
	v;
	constructor(v) {
		this.v = v;
	}
};
var PyError = class extends Error {
	pyName;
	line;
	constructor(pyName, message, line) {
		super(message);
		this.pyName = pyName;
		this.line = line;
	}
};
var Budget = class extends Error {
	reason;
	constructor(reason) {
		super(reason);
		this.reason = reason;
	}
};
var Endless = class extends Error {
	line;
	constructor(line) {
		super("endless");
		this.line = line;
	}
};
const typeName = (v) => typeof v === "number" ? "int" : v instanceof PyFloat ? "float" : typeof v === "boolean" ? "bool" : v === null ? "NoneType" : "list";
const floatRepr = (n) => Object.is(n, -0) ? "-0.0" : Number.isNaN(n) ? "nan" : !Number.isFinite(n) ? n > 0 ? "inf" : "-inf" : Number.isInteger(n) && Math.abs(n) < 1e16 ? `${n}.0` : String(n);
function repr(v) {
	if (typeof v === "number") return String(v);
	if (v instanceof PyFloat) return floatRepr(v.v);
	if (typeof v === "boolean") return v ? "True" : "False";
	if (v === null) return "None";
	return `[${v.map(repr).join(", ")}]`;
}
const truthy = (v) => typeof v === "number" ? v !== 0 : v instanceof PyFloat ? v.v !== 0 : typeof v === "boolean" ? v : v === null ? false : v.length > 0;
const numeric = (v) => typeof v === "number" ? {
	n: v,
	f: false
} : typeof v === "boolean" ? {
	n: v ? 1 : 0,
	f: false
} : v instanceof PyFloat ? {
	n: v.v,
	f: true
} : void 0;
const same$3 = (a, b) => {
	const x = numeric(a);
	const y = numeric(b);
	if (x && y) return x.n === y.n;
	if (a === null || b === null) return a === b;
	if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((e, i) => same$3(e, b[i]));
	return false;
};
function assignedNames(body, out = /* @__PURE__ */ new Set()) {
	for (const s of body) {
		if (s.k === "assign") out.add(s.name);
		if (s.k === "if") {
			assignedNames(s.then, out);
			assignedNames(s.orelse, out);
		}
		if (s.k === "while") assignedNames(s.body, out);
	}
	return out;
}
const DEFAULT_STEPS = 2e4;
const DEFAULT_BUDGET_MS = 2e3;
function runProgram(prog, args, o = {}) {
	const lines = /* @__PURE__ */ new Set();
	const branches = /* @__PURE__ */ new Set();
	let last = 0;
	let steps = 0;
	const maxSteps = o.maxSteps ?? 2e4;
	const now = o.now ?? (() => Date.now());
	const assigned = assignedNames(prog.body);
	const env = /* @__PURE__ */ new Map();
	const seen = /* @__PURE__ */ new Set();
	let cur = prog.headerLine;
	const err = (name, msg) => {
		throw new PyError(name, msg, cur);
	};
	const tick = () => {
		if (++steps > maxSteps) throw new Budget("steps");
		if ((steps & 31) === 0 && o.deadline !== void 0 && now() > o.deadline) throw new Budget("time");
	};
	const safe = (n) => {
		if (!Number.isSafeInteger(n)) throw new Budget("range");
		return n;
	};
	const envKey = () => [...env.entries()].sort((a, b) => a[0] < b[0] ? -1 : 1).map(([k, v]) => `${k}=${repr(v)}`).join(";");
	const arith = (op, a, b) => {
		if (op === "+" && Array.isArray(a) && Array.isArray(b)) return [...a, ...b];
		if (op === "+" && Array.isArray(a)) return err("TypeError", `can only concatenate list (not "${typeName(b)}") to list`);
		const x = numeric(a);
		const y = numeric(b);
		if (!x || !y) return err("TypeError", `unsupported operand type(s) for ${op}: '${typeName(a)}' and '${typeName(b)}'`);
		const fl = x.f || y.f;
		const wrap = (n) => fl ? new PyFloat(n) : safe(n);
		switch (op) {
			case "+": return wrap(x.n + y.n);
			case "-": return wrap(x.n - y.n);
			case "*": return wrap(x.n * y.n);
			case "/":
				if (y.n === 0) return err("ZeroDivisionError", "division by zero");
				return new PyFloat(x.n / y.n);
			case "//":
				if (y.n === 0) return err("ZeroDivisionError", fl ? "float floor division by zero" : "integer division or modulo by zero");
				return wrap(Math.floor(x.n / y.n));
			case "%": {
				if (y.n === 0) return err("ZeroDivisionError", fl ? "float modulo" : "integer modulo by zero");
				let r = x.n % y.n;
				if (r !== 0 && r < 0 !== y.n < 0) r += y.n;
				return wrap(r);
			}
		}
		return err("SystemError", `unknown operator ${op}`);
	};
	const compare = (op, a, b) => {
		if (op === "==") return same$3(a, b);
		if (op === "!=") return !same$3(a, b);
		const x = numeric(a);
		const y = numeric(b);
		if (!x || !y) return err("TypeError", `'${op}' not supported between instances of '${typeName(a)}' and '${typeName(b)}'`);
		return op === "<" ? x.n < y.n : op === "<=" ? x.n <= y.n : op === ">" ? x.n > y.n : x.n >= y.n;
	};
	const ev = (e) => {
		switch (e.k) {
			case "num": return e.f ? new PyFloat(e.v) : e.v;
			case "bool": return e.v;
			case "none": return null;
			case "var":
				if (env.has(e.name)) return env.get(e.name);
				if (assigned.has(e.name)) return err("UnboundLocalError", `cannot access local variable '${e.name}' where it is not associated with a value`);
				return err("NameError", `name '${e.name}' is not defined`);
			case "len": {
				const v = ev(e.arg);
				if (!Array.isArray(v)) return err("TypeError", `object of type '${typeName(v)}' has no len()`);
				return v.length;
			}
			case "index": {
				const a = ev(e.arr);
				const i = ev(e.idx);
				if (!Array.isArray(a)) return err("TypeError", `'${typeName(a)}' object is not subscriptable`);
				if (typeof i !== "number" && typeof i !== "boolean") return err("TypeError", `list indices must be integers or slices, not ${typeName(i)}`);
				let k = typeof i === "boolean" ? i ? 1 : 0 : i;
				if (k < 0) k += a.length;
				if (k < 0 || k >= a.length) return err("IndexError", "list index out of range");
				return a[k];
			}
			case "neg": {
				const v = ev(e.e);
				const n = numeric(v);
				if (!n) return err("TypeError", `bad operand type for unary -: '${typeName(v)}'`);
				return n.f ? new PyFloat(-n.n) : -n.n === 0 ? 0 : -n.n;
			}
			case "not": return !truthy(ev(e.e));
			case "and": {
				const l = ev(e.l);
				return truthy(l) ? ev(e.r) : l;
			}
			case "or": {
				const l = ev(e.l);
				return truthy(l) ? l : ev(e.r);
			}
			case "bin": {
				const l = ev(e.l);
				const r = ev(e.r);
				return [
					"<",
					"<=",
					">",
					">=",
					"==",
					"!="
				].includes(e.op) ? compare(e.op, l, r) : arith(e.op, l, r);
			}
		}
	};
	const block = (xs) => {
		for (const s of xs) {
			const d = stmt(s);
			if (d) return d;
		}
	};
	const stmt = (s) => {
		switch (s.k) {
			case "pass":
			case "raw": return;
			case "assign":
				tick();
				cur = s.line;
				last = s.line;
				lines.add(s.line);
				env.set(s.name, ev(s.expr));
				return;
			case "return":
				tick();
				cur = s.line;
				last = s.line;
				lines.add(s.line);
				return { value: s.expr ? ev(s.expr) : null };
			case "if": {
				tick();
				cur = s.line;
				last = s.line;
				lines.add(s.line);
				const c = truthy(ev(s.cond));
				branches.add(`B${s.line}${c ? "T" : "F"}`);
				return block(c ? s.then : s.orelse);
			}
			case "while": for (;;) {
				cur = s.line;
				const key = `${s.line}|${envKey()}`;
				if (seen.has(key)) throw new Endless(s.line);
				seen.add(key);
				tick();
				last = s.line;
				lines.add(s.line);
				const c = truthy(ev(s.cond));
				branches.add(`B${s.line}${c ? "T" : "F"}`);
				if (!c) return void 0;
				const d = block(s.body);
				if (d) return d;
			}
		}
	};
	const finish = (r) => ({
		...r,
		lines,
		branches,
		last,
		steps
	});
	try {
		if (args.length !== prog.params.length) {
			const n = prog.params.length;
			const missing = prog.params.slice(args.length);
			if (args.length < n) return finish({
				status: "error",
				name: "TypeError",
				message: `${prog.name}() missing ${missing.length} required positional argument${missing.length === 1 ? "" : "s"}: ${missing.map((m) => `'${m}'`).join(" and ")}`,
				line: prog.headerLine
			});
			return finish({
				status: "error",
				name: "TypeError",
				message: `${prog.name}() takes ${n} positional argument${n === 1 ? "" : "s"} but ${args.length} ${args.length === 1 ? "was" : "were"} given`,
				line: prog.headerLine
			});
		}
		prog.params.forEach((p, i) => env.set(p, args[i]));
		const d = block(prog.body);
		return finish({
			status: "ok",
			value: d ? d.value : null
		});
	} catch (e) {
		if (e instanceof PyError) return finish({
			status: "error",
			name: e.pyName,
			message: e.message,
			line: e.line
		});
		if (e instanceof Budget) return finish({
			status: "budget",
			reason: e.reason
		});
		if (e instanceof Endless) return finish({
			status: "endless",
			line: e.line
		});
		throw e;
	}
}
function linearSearch(items, target) {
	for (let i = 0; i < items.length; i++) if (items[i] === target) return i;
	return -1;
}
const ORACLE_NOTE = "AI tests take their expected answer from a plain linear search: the index of the target in the list, or -1 when it is not there. Their lists are sorted and have no repeats.";
const AI_LISTS = [
	{
		items: [],
		targets: [3]
	},
	{
		items: [5],
		targets: [
			5,
			1,
			9
		]
	},
	{
		items: [1, 3],
		targets: [
			1,
			3,
			0,
			2,
			4
		]
	},
	{
		items: [
			1,
			3,
			5,
			7,
			9
		],
		targets: [
			1,
			3,
			5,
			7,
			9,
			0,
			2,
			4,
			6,
			8,
			10
		]
	},
	{
		items: [
			1,
			3,
			5,
			7,
			9,
			11,
			13,
			15
		],
		targets: [
			1,
			7,
			15,
			0,
			8,
			16
		]
	}
];
function aiTests() {
	const out = [];
	for (const l of AI_LISTS) for (const t of l.targets) out.push({
		id: `a${out.length + 1}`,
		label: "AI",
		items: l.items,
		target: t,
		expected: linearSearch(l.items, t)
	});
	return out;
}
const studentTests = (ts) => ts.map((t) => ({
	id: t.id,
	label: "student",
	items: t.items,
	target: t.target,
	expected: t.expect
}));
const isSorted = (xs) => xs.every((x, i) => i === 0 || xs[i - 1] < x);
const arg = (items) => [...items];
function runSuite(prog, tests, o = {}) {
	const now = o.now ?? (() => Date.now());
	const deadline = now() + (o.budgetMs ?? 2e3);
	return tests.map((t) => {
		const base = {
			...t,
			unsorted: !isSorted(t.items),
			lines: [],
			branches: [],
			last: 0
		};
		if (now() > deadline) return {
			...base,
			outcome: "budget",
			got: "not run: the 2 second budget for the whole test run was used up"
		};
		const r = runProgram(prog, [arg(t.items), t.target], {
			maxSteps: o.maxSteps,
			deadline,
			now
		});
		const cov = {
			lines: [...r.lines].sort((a, b) => a - b),
			branches: [...r.branches].sort(),
			last: r.last
		};
		if (r.status === "budget") {
			const why = r.reason === "time" ? "ran past the 2 second budget" : r.reason === "steps" ? `used all ${o.maxSteps ?? 2e4} allowed steps without finishing` : "needed an integer larger than this interpreter handles";
			return {
				...base,
				...cov,
				outcome: "budget",
				got: `unknown: it ${why}`
			};
		}
		if (r.status === "endless") return {
			...base,
			...cov,
			outcome: "fail",
			infinite: true,
			line: r.line,
			got: `an endless loop: the same values came round again at the loop on Python line ${r.line}`
		};
		if (r.status === "error") return {
			...base,
			...cov,
			outcome: "fail",
			line: r.line,
			errorName: r.name,
			got: `${r.name}${r.name === "UnboundLocalError" ? " (a kind of NameError)" : ""}: ${r.message}`
		};
		const n = numeric(r.value);
		const ok = !!n && !Array.isArray(r.value) && n.n === t.expected;
		return {
			...base,
			...cov,
			outcome: ok ? "pass" : "fail",
			got: repr(r.value)
		};
	});
}
const listText = (xs) => `[${xs.join(", ")}]`;
const describeTest = (t) => `items ${listText(t.items)}, target ${t.target}`;
function guardsOf(body) {
	const g = /* @__PURE__ */ new Map();
	const walk = (xs, guard) => {
		for (const s of xs) {
			if (guard) g.set(s.id, guard);
			if (s.k === "if") {
				walk(s.then, {
					stmt: s.id,
					edge: "T"
				});
				walk(s.orelse, {
					stmt: s.id,
					edge: "F"
				});
			}
			if (s.k === "while") walk(s.body, {
				stmt: s.id,
				edge: "T"
			});
		}
	};
	walk(body);
	return g;
}
const ochiai = (ef, ep, F) => ef === 0 ? 0 : ef / Math.sqrt(F * (ef + ep));
function localise(runs, lineToStmt, order, guards) {
	const known = runs.filter((r) => r.outcome !== "budget");
	const F = known.filter((r) => r.outcome === "fail").length;
	if (!F) return [];
	const stmtsOf = (r) => new Set(r.lines.map((l) => lineToStmt.get(l)).filter((x) => !!x));
	const edgesOf = (r) => new Set(r.branches.map((b) => {
		const m = b.match(/^B(\d+)([TF])$/);
		const s = m ? lineToStmt.get(+m[1]) : void 0;
		return s ? `${s}:${m[2]}` : "";
	}).filter(Boolean));
	const cov = known.map((r) => ({
		fail: r.outcome === "fail",
		s: stmtsOf(r),
		e: edgesOf(r),
		last: lineToStmt.get(r.last)
	}));
	const count = (has) => {
		let ef = 0;
		let ep = 0;
		for (const c of cov) if (has(c)) c.fail ? ef++ : ep++;
		return {
			ef,
			ep
		};
	};
	const out = order.map((id) => {
		const { ef, ep } = count((c) => c.s.has(id));
		const edgeScore = (key) => {
			const x = count((c) => c.e.has(key));
			return ochiai(x.ef, x.ep, F);
		};
		const g = guards.get(id);
		const own = Math.max(edgeScore(`${id}:T`), edgeScore(`${id}:F`));
		const lead = g ? edgeScore(`${g.stmt}:${g.edge}`) : 0;
		const ends = cov.filter((c) => c.fail && c.last === id).length / F;
		return {
			stmt: id,
			score: ochiai(ef, ep, F),
			edge: Math.max(own, lead),
			ends,
			ef,
			ep,
			tied: false
		};
	});
	const pos = new Map(order.map((id, i) => [id, i]));
	out.sort((a, b) => b.score - a.score || b.edge - a.edge || b.ends - a.ends || pos.get(a.stmt) - pos.get(b.stmt));
	const ranked = out.filter((s) => s.score > 0);
	ranked.forEach((s, i) => {
		const o = ranked[i - 1];
		const n = ranked[i + 1];
		const eq = (x) => !!x && Math.abs(x.score - s.score) < 1e-12 && Math.abs(x.edge - s.edge) < 1e-12 && Math.abs(x.ends - s.ends) < 1e-12;
		s.tied = eq(o) || eq(n);
	});
	return ranked;
}

// web/src/demos/code.ts
function tokenize$1(raw) {
	const text = raw.replace(/[‘’]/g, "'").replace(/[–—−]/g, "-");
	const re = /(\r?\n)|([A-Za-z_][A-Za-z0-9_']*)|(\d+(?:\.\d+)?)|(<=|>=|!=|==|:=|\/\/|[<>=+\-*/%()[\]])|([,.;:!?])|(\S)/g;
	const out = [];
	let m;
	while (m = re.exec(text)) {
		const s = m.index;
		const e = s + m[0].length;
		if (m[1]) out.push({
			w: "\n",
			s,
			e,
			kind: "sep"
		});
		else if (m[2]) out.push({
			w: m[2].toLowerCase(),
			s,
			e,
			kind: "word"
		});
		else if (m[3]) out.push({
			w: m[3],
			s,
			e,
			kind: "num"
		});
		else if (m[4]) out.push({
			w: m[4],
			s,
			e,
			kind: "sym"
		});
		else if (m[5]) out.push({
			w: m[5],
			s,
			e,
			kind: "sep"
		});
		else out.push({
			w: m[6],
			s,
			e,
			kind: "sym"
		});
	}
	return out;
}
const NUMBER_WORDS$1 = {
	zero: 0,
	one: 1,
	two: 2,
	three: 3,
	four: 4,
	five: 5,
	six: 6,
	seven: 7,
	eight: 8,
	nine: 9,
	ten: 10,
	eleven: 11,
	twelve: 12,
	thirteen: 13,
	fourteen: 14,
	fifteen: 15,
	sixteen: 16,
	seventeen: 17,
	eighteen: 18,
	nineteen: 19,
	twenty: 20,
	thirty: 30,
	forty: 40,
	fifty: 50,
	sixty: 60,
	seventy: 70,
	eighty: 80,
	ninety: 90,
	hundred: 100
};
const numWord = (w) => Object.prototype.hasOwnProperty.call(NUMBER_WORDS$1, w) ? NUMBER_WORDS$1[w] : void 0;
const PY_KEYWORDS = /* @__PURE__ */ new Set([
	"false",
	"none",
	"true",
	"and",
	"as",
	"assert",
	"async",
	"await",
	"break",
	"class",
	"continue",
	"def",
	"del",
	"elif",
	"else",
	"except",
	"finally",
	"for",
	"from",
	"global",
	"if",
	"import",
	"in",
	"is",
	"lambda",
	"nonlocal",
	"not",
	"or",
	"pass",
	"raise",
	"return",
	"try",
	"while",
	"with",
	"yield",
	"len"
]);
const RESERVED = /* @__PURE__ */ new Set([
	"set",
	"to",
	"is",
	"are",
	"equals",
	"equal",
	"less",
	"greater",
	"than",
	"or",
	"and",
	"not",
	"plus",
	"minus",
	"times",
	"into",
	"over",
	"divided",
	"multiplied",
	"by",
	"mod",
	"modulo",
	"if",
	"then",
	"otherwise",
	"else",
	"elif",
	"while",
	"till",
	"until",
	"do",
	"return",
	"returns",
	"after",
	"end",
	"loop",
	"repeat",
	"floor",
	"of",
	"at",
	"let",
	"be",
	"becomes",
	"gets",
	"increase",
	"decrease",
	"increment",
	"decrement",
	"initialise",
	"initialize",
	"test",
	"the",
	"length",
	"len",
	"size",
	"open",
	"close",
	"bracket",
	...Object.keys(NUMBER_WORDS$1)
]);
const STARTERS = /* @__PURE__ */ new Set([
	"set",
	"let",
	"if",
	"otherwise",
	"else",
	"elif",
	"while",
	"till",
	"until",
	"return",
	"returns",
	"after",
	"increase",
	"decrease",
	"increment",
	"decrement",
	"initialise",
	"initialize",
	"test",
	"repeat",
	"end"
]);
const ITEM_WORDS = /* @__PURE__ */ new Set([
	"item",
	"items",
	"element",
	"elements",
	"entry",
	"entries",
	"value",
	"values"
]);
const FILLERS$1 = /* @__PURE__ */ new Set([
	"a",
	"an",
	"the",
	"and",
	"sorted",
	"list",
	"lists",
	"array",
	"arrays",
	"of",
	"numbers",
	"number",
	"integers",
	"integer",
	"to",
	"for",
	"in",
	"on",
	"with",
	"called",
	"named",
	"search",
	"also"
]);
const TERMINATORS = [
	".",
	";",
	"\n",
	"!",
	"?"
];
const IMPERATIVE = /* @__PURE__ */ new Set([
	"set",
	"let",
	"return",
	"returns",
	"increase",
	"decrease",
	"increment",
	"decrement",
	"initialise",
	"initialize",
	"test"
]);
const CONDITIONAL = /* @__PURE__ */ new Set([
	"if",
	"while",
	"till",
	"until",
	"repeat"
]);
const HEDGES = /* @__PURE__ */ new Set([
	"unless",
	"if",
	"while",
	"until",
	"till",
	"when",
	"whenever",
	"only",
	"except",
	"but",
	"because",
	"since",
	"without",
	"not",
	"never",
	"no",
	"nor",
	"neither",
	"don't",
	"dont",
	"doesn't",
	"doesnt",
	"instead",
	"or",
	"after",
	"before",
	"maybe",
	"perhaps",
	"suppose",
	"probably",
	"might",
	"should",
	"could",
	"would",
	"can't",
	"cant",
	"cannot",
	"however",
	"although",
	"though",
	"also",
	"even",
	"just",
	"actually"
]);
var ParseErr = class extends Error {
	pos;
	short;
	constructor(pos, message, short = 0) {
		super(message);
		this.pos = pos;
		this.short = short;
	}
};
const validName = (w) => /^[a-z_][a-z0-9_]*$/.test(w) && !RESERVED.has(w) && !PY_KEYWORDS.has(w);
var Parser = class {
	toks;
	src;
	a;
	pos = 0;
	noDiv = 0;
	wordedDiv = /* @__PURE__ */ new WeakSet();
	grouped = /* @__PURE__ */ new WeakSet();
	punctuated;
	constructor(toks, src, a) {
		this.toks = toks;
		this.src = src;
		this.a = a;
		this.punctuated = toks.some((t) => t.kind === "sep" && TERMINATORS.includes(t.w));
	}
	cur = () => this.toks[this.pos];
	at = (...ws) => {
		const t = this.cur();
		return !!t && t.kind === "word" && ws.includes(t.w);
	};
	atSym = (...ws) => {
		const t = this.cur();
		return !!t && t.kind === "sym" && ws.includes(t.w);
	};
	phrase = (...ws) => ws.every((w, i) => {
		const t = this.toks[this.pos + i];
		return !!t && t.kind === "word" && t.w === w;
	});
	take = (n = 1) => {
		this.pos += n;
	};
	eat = (...ws) => {
		if (this.at(...ws)) {
			this.pos++;
			return true;
		}
		return false;
	};
	eatPhrase = (...ws) => {
		if (this.phrase(...ws)) {
			this.pos += ws.length;
			return true;
		}
		return false;
	};
	skipSeps() {
		while (this.cur()?.kind === "sep") this.pos++;
	}
	eof = () => this.pos >= this.toks.length;
	fail(msg, at = this.pos) {
		throw new ParseErr(at, msg);
	}
	tokText(i) {
		const t = this.toks[i];
		return t ? this.src.slice(t.s, t.e) : "the end of the text";
	}
	wordsBetween(a, b) {
		return oneLine(this.src.slice(this.toks[a].s, this.toks[b].e));
	}
	newId(prefix = "s") {
		return `${prefix}${this.a.next++}`;
	}
	isStarter(i = this.pos) {
		const t = this.toks[i];
		if (!t) return false;
		if (t.kind === "sep") return false;
		if (t.kind !== "word") return false;
		if (STARTERS.has(t.w)) return true;
		return this.isNameAssign(i);
	}
	isNameAssign(i = this.pos) {
		const t = this.toks[i];
		const n = this.toks[i + 1];
		return !!t && t.kind === "word" && validName(t.w) && !!n && (n.kind === "word" && [
			"is",
			"equals",
			"becomes",
			"gets"
		].includes(n.w) || n.kind === "sym" && (n.w === "=" || n.w === ":="));
	}
	isLoopStart(i = this.pos) {
		const w = (k) => {
			const t = this.toks[i + k];
			return t && t.kind === "word" ? t.w : "";
		};
		return w(0) === "as" && w(1) === "long" && w(2) === "as" || w(0) === "keep" && w(1) === "going" || w(0) === "loop" && w(1) === "while";
	}
	isCloser(i = this.pos) {
		const w = (k) => {
			const t = this.toks[i + k];
			return t && t.kind === "word" ? t.w : "";
		};
		if (w(0) === "after" && (w(1) === "loop" || w(1) === "the" && w(2) === "loop")) return true;
		if (w(0) === "end" && [
			"while",
			"loop",
			"endwhile"
		].includes(w(1))) return true;
		if (w(0) === "end" && w(1) === "of" && (w(2) === "loop" || w(2) === "the" && w(3) === "loop")) return true;
		if (w(0) === "outside" && (w(1) === "loop" || w(1) === "the" && w(2) === "loop")) return true;
		if (w(0) === "when" && w(1) === "the" && w(2) === "loop" && [
			"ends",
			"finishes",
			"is",
			"terminates",
			"exits"
		].includes(w(3))) return true;
		if (w(0) === "endwhile") return true;
		return false;
	}
	closerLen(i = this.pos) {
		const w = (k) => {
			const t = this.toks[i + k];
			return t && t.kind === "word" ? t.w : "";
		};
		if (w(0) === "after" || w(0) === "outside") return w(1) === "the" ? 3 : 2;
		if (w(0) === "end" && w(1) === "of") return w(2) === "the" ? 4 : 3;
		if (w(0) === "end") return 2;
		if (w(0) === "when") return 4;
		return 1;
	}
	consumeCloser() {
		this.pos += this.closerLen();
	}
	atBoundary(extra = []) {
		let i = this.pos;
		while (this.toks[i]?.kind === "sep" && this.toks[i].w === ",") i++;
		const t = this.toks[i];
		if (!t || t.kind === "sep") return true;
		if (t.kind !== "word") return false;
		const startAt = (k) => {
			let j = k;
			while (this.toks[j]?.kind === "sep" && this.toks[j].w === ",") j++;
			const u = this.toks[j];
			return !!u && u.kind === "word" && (STARTERS.has(u.w) || this.isNameAssign(j) || this.isCloser(j) || this.isLoopStart(j));
		};
		if (STARTERS.has(t.w) || this.isNameAssign(i) || this.isCloser(i) || this.isLoopStart(i) || extra.includes(t.w)) return true;
		if (PARAM_HEADS.some((h) => h.every((w, k) => this.toks[i + k]?.kind === "word" && this.toks[i + k].w === w))) return true;
		if (t.w === "then") return startAt(i + 1);
		if (t.w === "and" && this.toks[i + 1]?.w === "then") return startAt(i + 2);
		return false;
	}
	afterLeaf(leaf) {
		let i = this.pos;
		let comma = false;
		while (this.toks[i]?.kind === "sep" && this.toks[i].w === ",") {
			i++;
			comma = true;
		}
		const t = this.toks[i];
		if (!t || t.kind === "sep") return true;
		if (t.kind !== "word") return false;
		if ([
			"otherwise",
			"else",
			"elif"
		].includes(t.w) || this.isCloser(i)) return true;
		const imperativeAt = (k) => {
			let j = k;
			while (this.toks[j]?.kind === "sep" && this.toks[j].w === ",") j++;
			const u = this.toks[j];
			return !!u && u.kind === "word" && (IMPERATIVE.has(u.w) || this.isNameAssign(j));
		};
		if (this.punctuated) {
			if (t.w === "then") return imperativeAt(i + 1);
			if (t.w === "and" && this.toks[i + 1]?.w === "then") return imperativeAt(i + 2);
			if (PARAM_HEADS.some((h) => h.every((w, k) => this.toks[i + k]?.kind === "word" && this.toks[i + k].w === w))) return comma;
			if (IMPERATIVE.has(t.w)) return true;
			return comma && this.isNameAssign(i);
		}
		if (CONDITIONAL.has(t.w) || this.isLoopStart(i)) return leaf?.k === "return" ? false : this.canParseStepAt(i);
		return this.atBoundary();
	}
	canParseStepAt(i) {
		const sp = this.pos;
		const sn = this.a.next;
		this.pos = i;
		try {
			this.stmtInner();
			return true;
		} catch (e) {
			if (!(e instanceof ParseErr)) throw e;
			return false;
		} finally {
			this.pos = sp;
			this.a.next = sn;
		}
	}
	stepEnd(j) {
		const sp = this.pos;
		const sn = this.a.next;
		this.pos = j;
		try {
			this.stmtInner();
			return this.pos;
		} catch (e) {
			if (!(e instanceof ParseErr)) throw e;
			return -1;
		} finally {
			this.pos = sp;
			this.a.next = sn;
		}
	}
	eatLead(...ws) {
		if (!this.at(...ws)) return false;
		let k = this.pos + 1;
		while (this.toks[k]?.kind === "sep" && this.toks[k].w === ",") k++;
		const u = this.toks[k];
		if (u && u.kind === "word" && (STARTERS.has(u.w) || this.isNameAssign(k) || this.isCloser(k) || this.isLoopStart(k))) {
			this.pos++;
			return true;
		}
		return false;
	}
	postfixGuard(s, start) {
		let i = this.pos;
		if (this.toks[i]?.kind === "sep" && this.toks[i].w === ",") i++;
		const t = this.toks[i];
		if (!t || t.kind !== "word" || ![
			"if",
			"when",
			"unless"
		].includes(t.w)) return void 0;
		if (!this.punctuated && s.k === "assign" && t.w === "if" && this.canParseStepAt(i)) return void 0;
		this.pos = i + 1;
		const c = this.cond();
		const end = this.pos - 1;
		const nx = this.toks[this.pos];
		if (!(!nx || nx.kind === "sep" && TERMINATORS.includes(nx.w) || nx.kind === "word" && ([
			"otherwise",
			"else",
			"elif"
		].includes(nx.w) || this.isCloser(this.pos)))) this.fail(`I could not read "${this.tokText(this.pos)}" after that condition`);
		return {
			id: this.newId(),
			k: "if",
			cond: t.w === "unless" ? {
				k: "not",
				e: c
			} : c,
			then: [s],
			orelse: [],
			words: this.wordsBetween(start, end)
		};
	}
	condEnds(extra) {
		const t = this.cur();
		return !t || t.kind === "sep" || this.atBoundary(extra);
	}
	bareThenAssign(c) {
		return (c.k === "var" || c.k === "num") && this.isNameAssign();
	}
	endStep(leaf) {
		if (!this.afterLeaf(leaf)) {
			let i = this.pos;
			while (this.toks[i]?.kind === "sep" && this.toks[i].w === ",") i++;
			this.fail(`I could not read "${this.tokText(i)}" after this step`, i);
		}
	}
	name() {
		const t = this.cur();
		if (!t || t.kind !== "word") return this.fail(`I expected a variable name but found ${t ? `"${this.tokText(this.pos)}"` : "the end of the sentence"}`);
		if (PY_KEYWORDS.has(t.w) && !RESERVED.has(t.w)) return this.fail(`"${t.w}" is a Python keyword, so it cannot be a variable name`);
		if (!validName(t.w)) return this.fail(`"${this.tokText(this.pos)}" cannot be used as a variable name here`);
		this.pos++;
		return t.w;
	}
	listVar() {
		return this.a.params[0];
	}
	additive() {
		let l = this.mul();
		for (;;) {
			const spoken = this.at("plus", "minus");
			if (spoken || this.atSym("+", "-")) {
				const op = this.cur().w === "plus" || this.cur().w === "+" ? "+" : "-";
				this.take();
				const r = this.mul();
				if (spoken && this.wordedDiv.has(r)) return this.fail("\"plus/minus ... divided by\" can mean two things: only the last value divided, or the whole sum divided. Say \"low plus the quantity high divided by two\" for the first, or \"low plus high, the whole divided by two\" (or \"floor of low plus high by two\") for the second");
				l = {
					k: "bin",
					op,
					l,
					r
				};
			} else break;
		}
		return this.noDiv ? l : this.wholeDivide(l);
	}
	wholeDivide(l) {
		let i = this.pos;
		while (this.toks[i]?.kind === "sep" && this.toks[i].w === ",") i++;
		if (!(this.toks[i]?.w === "the" && this.toks[i + 1]?.w === "whole")) return l;
		this.pos = i + 2;
		if (this.phrase("divided", "by")) this.take(2);
		else if (this.at("by", "over") || this.atSym("/")) this.take();
		else return this.fail("\"the whole\" needs \"divided by\" and a divisor, for example \"low plus high, the whole divided by two\"");
		return {
			k: "bin",
			op: "/",
			l,
			r: this.unary()
		};
	}
	mul() {
		let l = this.unary();
		for (;;) if (this.at("times", "into") || this.atSym("*")) {
			this.take();
			l = {
				k: "bin",
				op: "*",
				l,
				r: this.unary()
			};
		} else if (this.phrase("multiplied", "by")) {
			this.take(2);
			l = {
				k: "bin",
				op: "*",
				l,
				r: this.unary()
			};
		} else if (!this.noDiv && (this.phrase("divided", "by") || this.at("by", "over"))) {
			this.take(this.phrase("divided", "by") ? 2 : 1);
			l = {
				k: "bin",
				op: "/",
				l,
				r: this.unary()
			};
			this.wordedDiv.add(l);
		} else if (!this.noDiv && this.atSym("/")) {
			this.take();
			l = {
				k: "bin",
				op: "/",
				l,
				r: this.unary()
			};
		} else if (this.atSym("//")) {
			this.take();
			l = {
				k: "bin",
				op: "//",
				l,
				r: this.unary()
			};
		} else if (this.at("mod", "modulo") || this.atSym("%")) {
			this.take();
			l = {
				k: "bin",
				op: "%",
				l,
				r: this.unary()
			};
		} else return l;
	}
	unary() {
		if (this.at("minus") || this.atSym("-")) {
			this.take();
			return {
				k: "neg",
				e: this.unary()
			};
		}
		return this.atom();
	}
	atom() {
		if (this.phrase("the", "quantity")) {
			this.take(2);
			const q = this.mul();
			this.wordedDiv.delete(q);
			return q;
		}
		this.eat("the");
		const t = this.cur();
		if (!t) return this.fail("the sentence ends where a value should be");
		if (t.kind === "num") {
			const v = t.w.includes(".") ? parseFloat(t.w) : parseInt(t.w, 10);
			if (!Number.isSafeInteger(Math.trunc(v)) || !/^\d+(\.\d+)?$/.test(String(v))) return this.fail(`the number ${t.w.slice(0, 20)}${t.w.length > 20 ? "..." : ""} is too large or too long for me to keep exactly`);
			this.take();
			return t.w.includes(".") ? {
				k: "num",
				v,
				f: true
			} : {
				k: "num",
				v
			};
		}
		if (t.kind === "sym" && t.w === "(") {
			this.take();
			const keep = this.noDiv;
			this.noDiv = 0;
			const e = this.additive();
			this.noDiv = keep;
			if (!this.atSym(")")) return this.fail("a bracket was opened and not closed");
			this.take();
			return e;
		}
		if (t.kind !== "word") return this.fail(`I cannot read "${this.tokText(this.pos)}" here`);
		if (this.phrase("open", "bracket") || this.phrase("open", "brackets")) {
			this.take(2);
			const keep = this.noDiv;
			this.noDiv = 0;
			const e = this.additive();
			this.noDiv = keep;
			if (!this.eatPhrase("close", "bracket")) return this.fail("a bracket was opened and not closed");
			return e;
		}
		if (numWord(t.w) !== void 0) {
			this.take();
			return {
				k: "num",
				v: numWord(t.w)
			};
		}
		if (t.w === "true" || t.w === "false") {
			this.take();
			return {
				k: "bool",
				v: t.w === "true"
			};
		}
		if (t.w === "floor") {
			this.take();
			this.eat("of");
			this.noDiv++;
			const l = this.additive();
			this.noDiv--;
			if (this.phrase("divided", "by")) this.take(2);
			else if (this.at("by", "over") || this.atSym("/")) this.take();
			else return this.fail("\"floor of\" needs \"by\" (or \"divided by\") and a divisor, for example \"floor of low plus high by two\"");
			return {
				k: "bin",
				op: "//",
				l,
				r: this.unary()
			};
		}
		if (t.w === "len" && this.toks[this.pos + 1]?.w === "(") {
			this.take(2);
			const arg = this.additive();
			if (!this.atSym(")")) return this.fail("a bracket was opened and not closed");
			this.take();
			return {
				k: "len",
				arg
			};
		}
		if ([
			"length",
			"len",
			"size"
		].includes(t.w)) {
			this.take();
			if (!this.eat("of")) return this.fail(`"${t.w}" needs "of" and a list, for example "length of items"`);
			return {
				k: "len",
				arg: this.atom()
			};
		}
		if (t.w === "middle" && ITEM_WORDS.has(this.toks[this.pos + 1]?.w ?? "")) {
			this.take(2);
			const arr = this.listVar();
			if (!arr) return this.fail("\"the middle item\" needs a list, and no inputs were named");
			return {
				k: "index",
				arr: {
					k: "var",
					name: arr
				},
				idx: {
					k: "var",
					name: "mid"
				}
			};
		}
		if (ITEM_WORDS.has(t.w) && this.toks[this.pos + 1]?.w === "at") {
			this.take(2);
			this.eat("index", "position", "location");
			const idx = this.unary();
			const arr = this.listVar() ?? (t.w.endsWith("s") && t.w !== "item" ? t.w : void 0);
			if (!arr) return this.fail(`"the ${t.w} at ..." needs a list, and no inputs were named`);
			return {
				k: "index",
				arr: {
					k: "var",
					name: arr
				},
				idx
			};
		}
		let e = {
			k: "var",
			name: this.name()
		};
		while (this.atSym("[")) {
			this.take();
			const idx = this.additive();
			if (!this.atSym("]")) return this.fail("a square bracket was opened and not closed");
			this.take();
			e = {
				k: "index",
				arr: e,
				idx
			};
		}
		return e;
	}
	cond() {
		let l = this.andC();
		while (this.at("or") && !this.starterAfter(1)) {
			this.take();
			const r = this.andC();
			if (l.k === "and" && !this.grouped.has(l) || r.k === "and" && !this.grouped.has(r)) return this.fail("a condition that mixes \"and\" with \"or\" can be read two ways. Put one pair in brackets, for example \"open bracket low is 1 and high is 2 close bracket or mid is 3\", or use separate if steps");
			l = {
				k: "or",
				l,
				r
			};
		}
		return l;
	}
	starterAfter(k) {
		const t = this.toks[this.pos + k];
		return !t || t.kind === "sep" || t.kind === "word" && (STARTERS.has(t.w) || t.w === "then");
	}
	andC() {
		let l = this.notC();
		while (this.at("and") && !this.starterAfter(1)) {
			this.take();
			l = {
				k: "and",
				l,
				r: this.notC()
			};
		}
		return l;
	}
	notC() {
		if (this.at("not")) {
			this.take();
			return {
				k: "not",
				e: this.notC()
			};
		}
		if (this.atSym("(") || this.phrase("open", "bracket")) {
			const save = this.pos;
			this.take(this.atSym("(") ? 1 : 2);
			try {
				const inner = this.cond();
				const closed = this.atSym(")") ? (this.take(), true) : this.eatPhrase("close", "bracket");
				const boolish = inner.k === "and" || inner.k === "or" || inner.k === "not" || inner.k === "bin" && [
					"<",
					"<=",
					">",
					">=",
					"==",
					"!="
				].includes(inner.op);
				const t = this.cur();
				const opAhead = !!t && (t.kind === "sym" && [
					"<",
					"<=",
					">",
					">=",
					"==",
					"=",
					"!=",
					"+",
					"-",
					"*",
					"/",
					"%",
					"//"
				].includes(t.w) || t.kind === "word" && [
					"is",
					"are",
					"equals",
					"equal",
					"plus",
					"minus",
					"times",
					"into",
					"over",
					"divided",
					"multiplied",
					"by",
					"mod",
					"modulo",
					"less",
					"greater",
					"at",
					"not"
				].includes(t.w));
				if (closed && boolish && !opAhead) {
					this.grouped.add(inner);
					return inner;
				}
			} catch (e) {
				if (!(e instanceof ParseErr)) throw e;
			}
			this.pos = save;
		}
		return this.cmp();
	}
	cmp() {
		const l = this.additive();
		const op = this.cmpOp();
		if (!op) return l;
		return {
			k: "bin",
			op,
			l,
			r: this.additive()
		};
	}
	cmpOp() {
		const save = this.pos;
		if (this.cur()?.kind === "sym") {
			const s = this.cur().w;
			const m = {
				"<": "<",
				"<=": "<=",
				">": ">",
				">=": ">=",
				"==": "==",
				"=": "==",
				"!=": "!="
			};
			if (s in m) {
				this.take();
				return m[s];
			}
			return;
		}
		const isWord = this.eat("is", "are");
		const tryPhrases = () => {
			if (this.phrase("less", "than") || this.phrase("lesser", "than") || this.phrase("smaller", "than") || this.phrase("fewer", "than")) {
				this.take(2);
				if (this.eatPhrase("or", "equal", "to") || this.eatPhrase("or", "equals")) return "<=";
				return "<";
			}
			if (this.phrase("greater", "than") || this.phrase("more", "than") || this.phrase("bigger", "than") || this.phrase("larger", "than")) {
				this.take(2);
				if (this.eatPhrase("or", "equal", "to") || this.eatPhrase("or", "equals")) return ">=";
				return ">";
			}
			if (this.phrase("at", "most") || this.phrase("no", "more", "than")) {
				this.take(this.phrase("at", "most") ? 2 : 3);
				return "<=";
			}
			if (this.phrase("at", "least") || this.phrase("no", "less", "than")) {
				this.take(this.phrase("at", "least") ? 2 : 3);
				return ">=";
			}
			if (this.phrase("not", "equal", "to") || this.phrase("not", "equal")) {
				this.take(this.phrase("not", "equal", "to") ? 3 : 2);
				return "!=";
			}
			if (this.phrase("different", "from")) {
				this.take(2);
				return "!=";
			}
			if (this.phrase("equal", "to")) {
				this.take(2);
				return "==";
			}
			if (this.at("equals", "equal")) {
				this.take();
				return "==";
			}
		};
		const p = tryPhrases();
		if (p) return p;
		if (isWord) {
			if (this.at("not") && !this.starterAfter(1)) {
				this.take();
				return "!=";
			}
			if (this.starterAfter(0)) return this.fail("\"is\" needs something to compare with");
			return "==";
		}
		this.pos = save;
	}
	stmt() {
		this.skipSeps();
		const start = this.pos;
		const s = this.stmtInner();
		if (s.k === "assign" || s.k === "return") {
			const g = this.postfixGuard(s, start);
			if (g) return g;
			this.endStep(s);
		}
		return s;
	}
	stmtInner() {
		this.skipSeps();
		const start = this.pos;
		const t = this.cur();
		if (!t) return this.fail("the sentence ends too early");
		if (t.kind !== "word") return this.fail(`I cannot start a step with "${this.tokText(this.pos)}"`);
		if (t.w === "if") return this.parseIf(false);
		if ([
			"while",
			"till",
			"until"
		].includes(t.w) || this.phrase("as", "long", "as") || this.phrase("repeat", "while") || this.phrase("repeat", "until") || this.phrase("keep", "going", "while") || this.phrase("loop", "while")) return this.parseLoop();
		if (t.w === "return" || t.w === "returns") {
			this.take();
			let expr;
			const n = this.cur();
			if (n && n.kind !== "sep" && !this.isStarter() && !this.isCloser()) expr = this.additive();
			return {
				id: this.newId(),
				k: "return",
				expr,
				words: this.wordsBetween(start, this.pos - 1)
			};
		}
		if ([
			"set",
			"initialise",
			"initialize"
		].includes(t.w) || t.w === "let" && this.toks[this.pos + 1]?.kind === "word") {
			this.take();
			const nm = this.name();
			if (this.eat("to", "as", "be")) {} else if (this.atSym("=", ":=")) this.take();
			else if (this.eat("equal", "equals")) this.eat("to");
			else return this.fail(`after "${t.w} ${nm}" I expected "to" and a value`);
			return {
				id: this.newId(),
				k: "assign",
				name: nm,
				expr: this.additive(),
				words: this.wordsBetween(start, this.pos - 1)
			};
		}
		if (["increase", "decrease"].includes(t.w)) {
			this.take();
			const nm = this.name();
			if (!this.eat("by")) return this.fail(`after "${t.w} ${nm}" I expected "by" and an amount`);
			const amount = this.additive();
			return {
				id: this.newId(),
				k: "assign",
				name: nm,
				expr: {
					k: "bin",
					op: t.w === "increase" ? "+" : "-",
					l: {
						k: "var",
						name: nm
					},
					r: amount
				},
				words: this.wordsBetween(start, this.pos - 1)
			};
		}
		if (["increment", "decrement"].includes(t.w)) {
			this.take();
			const nm = this.name();
			return {
				id: this.newId(),
				k: "assign",
				name: nm,
				expr: {
					k: "bin",
					op: t.w === "increment" ? "+" : "-",
					l: {
						k: "var",
						name: nm
					},
					r: {
						k: "num",
						v: 1
					}
				},
				words: this.wordsBetween(start, this.pos - 1)
			};
		}
		if (t.w === "otherwise" || t.w === "else" || t.w === "elif") return this.fail(`"${t.w}" has no "if" before it`);
		if (this.isCloser()) throw new ParseErr(this.pos, "this marks the end of a loop, but there is no open loop", this.closerLen());
		if (this.isNameAssign()) {
			const nm = this.name();
			this.take();
			this.eat("equal");
			this.eat("to");
			return {
				id: this.newId(),
				k: "assign",
				name: nm,
				expr: this.additive(),
				words: this.wordsBetween(start, this.pos - 1)
			};
		}
		return this.fail(`I do not know how to read "${this.tokText(this.pos)}" as the start of a step`);
	}
	branchBody() {
		const body = [this.stmt()];
		for (;;) {
			const save = this.pos;
			this.skipSeps();
			if (this.at("then") || this.at("and") && this.toks[this.pos + 1]?.w === "then") {
				this.pos += this.at("and") ? 2 : 1;
				body.push(this.stmt());
			} else {
				this.pos = save;
				return body;
			}
		}
	}
	parseIf(afterElif) {
		const start = this.pos;
		if (!afterElif) this.take();
		const cond = this.cond();
		const end = this.pos - 1;
		if (!this.condEnds(["then"]) || this.bareThenAssign(cond)) this.fail(`I could not read "${this.tokText(this.pos)}" after that condition`);
		this.skipSeps();
		this.eatLead("then");
		const then = this.branchBody();
		let orelse = [];
		const save = this.pos;
		this.skipSeps();
		if (this.at("otherwise", "else", "elif")) {
			const kw = this.cur().w;
			this.take();
			this.skipSeps();
			if (kw === "elif") orelse = [this.parseIf(true)];
			else if (this.at("if")) orelse = [this.parseIf(false)];
			else orelse = this.branchBody();
		} else this.pos = save;
		const keep = this.pos;
		this.skipSeps();
		if (!this.eatPhrase("end", "if") && !this.eat("endif")) this.pos = keep;
		return {
			id: this.newId(),
			k: "if",
			cond,
			then,
			orelse,
			words: this.wordsBetween(start, end)
		};
	}
	parseLoop() {
		const start = this.pos;
		let until = false;
		if (this.phrase("as", "long", "as")) this.take(3);
		else if (this.phrase("repeat", "while") || this.phrase("loop", "while")) this.take(2);
		else if (this.phrase("repeat", "until")) {
			this.take(2);
			until = true;
		} else if (this.phrase("keep", "going", "while")) this.take(3);
		else {
			until = this.at("until");
			this.take();
		}
		const c = this.cond();
		const end = this.pos - 1;
		if (!this.condEnds(["do", "then"]) || this.bareThenAssign(c)) this.fail(`I could not read "${this.tokText(this.pos)}" after that condition`);
		this.skipSeps();
		this.eatLead("do", "then");
		const body = this.seq(true);
		if (this.isCloser()) this.consumeCloser();
		if (!body.length) return this.fail("this loop has no steps inside it", start);
		return {
			id: this.newId(),
			k: "while",
			cond: until ? {
				k: "not",
				e: c
			} : c,
			body,
			words: this.wordsBetween(start, end)
		};
	}
	seq(inLoop) {
		const out = [];
		for (;;) {
			this.skipSeps();
			if (this.eof()) break;
			if (inLoop && (this.isCloser() || this.at("otherwise", "else", "elif"))) break;
			const start = this.pos;
			try {
				out.push(this.stmt());
			} catch (e) {
				if (!(e instanceof ParseErr)) throw e;
				out.push(this.rawFrom(start, e));
			}
		}
		return out;
	}
	rawFrom(start, e) {
		let j = start + 1;
		if (e.short) j = start + e.short;
		else {
			this.toks[start].kind === "word" && [
				"if",
				"while",
				"till",
				"until",
				"otherwise",
				"else",
				"elif",
				"as",
				"repeat",
				"keep",
				"loop"
			].includes(this.toks[start].w);
			let swallow = true;
			while (j < this.toks.length) {
				const t = this.toks[j];
				if (t.kind === "sep" && TERMINATORS.includes(t.w)) break;
				if (!this.punctuated && t.kind === "word") {
					if (HEDGES.has(t.w)) {
						j = this.toks.length;
						break;
					}
					if (this.isStarter(j) || this.isCloser(j)) {
						if (swallow && !this.isCloser(j)) {
							swallow = false;
							const end = this.stepEnd(j);
							j = end > j ? end : j + 1;
							continue;
						}
						break;
					}
				}
				j++;
			}
		}
		const lastTok = this.toks[Math.max(start, j - 1)];
		const text = oneLine(this.src.slice(this.toks[start].s, lastTok.e));
		this.pos = j;
		return {
			id: this.newId(),
			k: "raw",
			text,
			reason: `${e.message}`
		};
	}
};
const LEAD_INS = /* @__PURE__ */ new Set([
	"taking",
	"takes",
	"of",
	"on",
	"for",
	"with",
	"given",
	"using",
	"that",
	"which",
	"inputs",
	"input",
	"parameters",
	"arguments"
]);
const PARAM_HEADS = [
	["inputs", "are"],
	["inputs", "is"],
	["input", "is"],
	["input", "are"],
	["parameters", "are"],
	["arguments", "are"],
	["it", "takes"],
	[
		"we",
		"are",
		"given"
	],
	[
		"we",
		"are",
		"given"
	],
	["takes"],
	["taking"],
	["given"],
	["inputs"],
	["input"],
	["parameters"],
	["arguments"]
];
const snakeName = (title) => {
	const n = title.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "algorithm";
	const safe = /^[0-9]/.test(n) ? `a_${n}` : n;
	return PY_KEYWORDS.has(safe) ? `${safe}_` : safe;
};
const KNOWN_TITLES = [
	"binary search",
	"linear search",
	"sequential search",
	"bubble sort",
	"selection sort",
	"insertion sort",
	"merge sort",
	"quick sort",
	"greatest common divisor",
	"factorial",
	"fibonacci"
];
const TITLE_LEAD = /* @__PURE__ */ new Set([
	"write",
	"implement",
	"design",
	"the",
	"a",
	"an",
	"lets",
	"let's",
	"we",
	"will",
	"now",
	"next",
	"first",
	"okay",
	"ok",
	"so",
	"explain",
	"describe",
	"about",
	"is",
	"are",
	"going",
	"to"
]);
function titleOf(words) {
	let w = [...words];
	while (w.length && TITLE_LEAD.has(w[0])) w.shift();
	if (w.length > 1 && w[0] === "title") return w.slice(1).join(" ");
	if (w.length > 2 && [
		"algorithm",
		"function",
		"program"
	].includes(w[0]) && [
		"for",
		"called",
		"named",
		"of"
	].includes(w[1])) return w.slice(2).join(" ");
	if (w.length > 1 && [
		"algorithm",
		"function",
		"program"
	].includes(w[w.length - 1])) return w.slice(0, -1).join(" ");
	while (w.length && [
		"algorithm",
		"function",
		"program",
		"for"
	].includes(w[0])) w.shift();
	return KNOWN_TITLES.includes(w.join(" ")) ? w.join(" ") : void 0;
}
function paramList(p) {
	const names = [];
	let justName = false;
	for (;;) {
		const t = p.cur();
		if (!t) break;
		if (t.kind === "sep" && t.w === ",") {
			p.take();
			justName = false;
			continue;
		}
		if (t.kind !== "word") break;
		if (FILLERS$1.has(t.w)) {
			const nx = p.toks[p.pos + 1];
			if (!(t.w === "a" && (!nx || nx.kind === "sep" || nx.kind === "word" && nx.w === "and"))) {
				p.take();
				justName = false;
				continue;
			}
		}
		if (p.isStarter() || p.isCloser()) break;
		if (!validName(t.w) || justName) break;
		names.push(t.w);
		justName = true;
		p.take();
	}
	return [...new Set(names)];
}
function parseTest(p, start) {
	p.take();
	p.eat("case");
	while (p.cur()?.kind === "sep") p.take();
	const number = () => {
		let neg = false;
		if (p.at("minus") || p.atSym("-")) {
			p.take();
			neg = true;
		}
		const t = p.cur();
		if (t?.kind === "num" && !t.w.includes(".")) {
			const v = parseInt(t.w, 10);
			if (!Number.isSafeInteger(v)) return p.fail("a test number is too large for me to keep exactly");
			p.take();
			return neg ? -v : v;
		}
		if (t?.kind === "word" && numWord(t.w) !== void 0) {
			p.take();
			return neg ? -numWord(t.w) : numWord(t.w);
		}
		return p.fail(`a test needs whole numbers, and I found ${t ? `"${p.tokText(p.pos)}"` : "nothing"}`);
	};
	p.eat("in", "on", "with", "for", "list", "array", "items", "input");
	p.eat("list", "array", "items");
	const items = [];
	const FIND = [
		"find",
		"search",
		"target",
		"look",
		"looking",
		"seek",
		"finding",
		"searching"
	];
	if (p.at("empty")) {
		p.take();
		p.eat("list", "array");
	} else while (!p.eof() && !p.at(...FIND)) {
		if (p.cur()?.kind === "sep" || p.at("and")) {
			p.take();
			continue;
		}
		items.push(number());
	}
	if (!p.at(...FIND)) return p.fail("a test needs \"find\" and the number to look for, for example \"test: in 1 3 5 7 find 7 expect 3\"");
	p.take();
	p.eat("for");
	p.eat("the");
	p.eat("target");
	while (p.cur()?.kind === "sep") p.take();
	const target = number();
	while (p.cur()?.kind === "sep") p.take();
	if (!(p.at("expect", "expected", "expecting", "returns", "gives", "result", "answer") || p.phrase("should", "give") || p.phrase("should", "return") || p.phrase("should", "be"))) return p.fail("a test needs \"expect\" and the expected answer");
	if (p.at("should")) p.take(2);
	else p.take();
	p.eat("is", "be", "the");
	p.eat("answer", "result", "index");
	while (p.cur()?.kind === "sep") p.take();
	let expect;
	if (p.phrase("not", "found") || p.at("none", "nothing")) {
		p.take(p.at("not") ? 2 : 1);
		expect = -1;
	} else expect = number();
	p.endStep();
	return {
		id: p.newId("t"),
		items,
		target,
		expect,
		words: p.wordsBetween(start, p.pos - 1)
	};
}
function addDictation$2(base, text) {
	const a = base ? clone$2(base) : {
		kind: "algorithm",
		title: "",
		name: "",
		params: [],
		headerWords: "",
		body: [],
		tests: [],
		next: 1
	};
	const toks = tokenize$1(text);
	if (!toks.some((t) => t.kind === "word" || t.kind === "num")) return "there are no words to read";
	const p = new Parser(toks, text, a);
	let understood = 0;
	let firstProblem = "";
	let titled = !!a.title;
	let hdrFirst = -1;
	let hdrLast = -1;
	while (!p.eof()) {
		p.skipSeps();
		if (p.eof()) break;
		const start = p.pos;
		const t = p.cur();
		const saved = {
			title: a.title,
			name: a.name,
			params: [...a.params],
			titled
		};
		try {
			if (t.kind === "word" && t.w === "test") {
				a.tests.push(parseTest(p, start));
				understood++;
				continue;
			}
			const head = t.kind === "word" ? PARAM_HEADS.find((h) => p.phrase(...h)) : void 0;
			if (head) {
				p.take(head.length);
				const names = paramList(p);
				if (!names.length) p.fail("I did not find any input names after that");
				p.endStep();
				a.params = names;
				if (hdrFirst < 0) hdrFirst = start;
				hdrLast = p.pos - 1;
				understood++;
				continue;
			}
			if (!titled && !a.body.length && t.kind === "word" && !p.isStarter() && !p.isCloser() && !p.isLoopStart()) {
				const words = [];
				let i = p.pos;
				while (i < toks.length && toks[i].kind === "word" && !p.isStarter(i) && !p.isLoopStart(i) && words.length < 10) {
					words.push(toks[i].w);
					i++;
				}
				const cuts = [...words.map((w, k) => k > 0 && LEAD_INS.has(w) ? k : -1).filter((k) => k > 0), words.length];
				let kept;
				for (const cut of cuts) {
					const t = titleOf(words.slice(0, cut));
					if (t) {
						kept = t.split(" ");
						i = p.pos + cut;
						break;
					}
				}
				if (kept && kept.length >= 1 && kept.length <= 5 && i > p.pos) {
					p.pos = i;
					a.title = kept.join(" ");
					a.name = snakeName(a.title);
					titled = true;
					const lead = p.cur();
					if (lead?.kind === "word" && LEAD_INS.has(lead.w) && ![
						"inputs",
						"input",
						"parameters",
						"arguments"
					].includes(lead.w)) {
						p.take();
						const names = paramList(p);
						if (names.length) a.params = names;
					}
					p.endStep();
					if (hdrFirst < 0) hdrFirst = start;
					hdrLast = Math.max(start, p.pos - 1);
					understood++;
					continue;
				}
			}
			const s = p.stmt();
			a.body.push(s);
			if (s.k !== "raw") understood++;
		} catch (e) {
			if (!(e instanceof ParseErr)) throw e;
			a.title = saved.title;
			a.name = saved.name;
			a.params = saved.params;
			titled = saved.titled;
			const raw = p.rawFrom(start, e);
			if (raw.k === "raw" && !firstProblem) firstProblem = raw.reason;
			a.body.push(raw);
		}
	}
	if (hdrFirst >= 0) a.headerWords = oneLine(`${a.headerWords} ${p.wordsBetween(hdrFirst, hdrLast)}`);
	if (!base && !understood) return firstProblem || "I could not read this as an algorithm";
	if (!a.title) {
		a.title = "algorithm";
		a.name = "algorithm";
	}
	return a;
}
const hasUnread = (a) => allStmts(a.body).some((s) => s.k === "raw");
const unreadOf = (a) => allStmts(a.body).filter((s) => s.k === "raw");
const ORD$1 = {
	one: 1,
	two: 2,
	three: 3,
	four: 4,
	five: 5,
	six: 6,
	seven: 7,
	eight: 8,
	nine: 9,
	ten: 10,
	eleven: 11,
	twelve: 12
};
const lineNo = (s) => /^\d+$/.test(s) ? parseInt(s, 10) : ORD$1[s.toLowerCase()];
function findStmt(body, id) {
	return allStmts(body).find((s) => s.id === id);
}
function containing(body, id) {
	if (body.some((s) => s.id === id)) return body;
	for (const s of body) {
		const kids = s.k === "if" ? [s.then, s.orelse] : s.k === "while" ? [s.body] : [];
		for (const k of kids) {
			const r = containing(k, id);
			if (r) return r;
		}
	}
}
function parseCondition(text, a) {
	const toks = tokenize$1(text.replace(/[.?!]+$/, ""));
	const p = new Parser(toks, text, clone$2(a));
	try {
		while (p.at("if", "while", "till", "until", "otherwise", "elif", "else", "so", "when")) p.take();
		if (p.at("the") && p.toks[p.pos + 1]?.w === "condition") p.take(2);
		p.eat("is");
		const c = p.cond();
		while (p.cur()?.kind === "sep") p.take();
		if (!p.eof()) return `I could not read "${p.tokText(p.pos)}"`;
		return c;
	} catch (e) {
		if (e instanceof ParseErr) return e.message;
		throw e;
	}
}
function parseSteps(text, a) {
	const copy = clone$2(a);
	const toks = tokenize$1(text.replace(/[.?!]+$/, ""));
	const stmts = new Parser(toks, text, copy).seq(false);
	const raw = stmts.find((s) => s.k === "raw");
	if (raw) return `${raw.reason} ("${raw.text}")`;
	if (!stmts.length) return "there is nothing to read";
	return {
		stmts,
		next: copy.next
	};
}
function lineRef(a, viewWord, n) {
	const view = /python/i.test(viewWord ?? "") ? "Python" : "pseudocode";
	const lines = view === "Python" ? renderPython(a) : renderPseudo(a);
	if (!Number.isFinite(n) || n < 1 || n > lines.length) return `There is no ${view} line ${Number.isFinite(n) ? n : "?"}: it has ${lines.length} line${lines.length === 1 ? "" : "s"}.`;
	const l = lines[n - 1];
	return {
		stmt: l.stmt,
		role: l.role,
		n,
		total: lines.length,
		view
	};
}
const withNext = (a, next) => ({
	...a,
	next
});
function applyCodeCommand(t, base) {
	let m;
	if (m = t.match(/^(?:add )?(?:a )?(test\b.*)$/i)) {
		if (!base) return { refuse: "Dictate the algorithm first, then add tests." };
		const a = clone$2(base);
		const toks = tokenize$1(m[1]);
		const p = new Parser(toks, m[1], a);
		try {
			const test = parseTest(p, 0);
			p.skipSeps();
			if (!p.eof()) return { refuse: `I could not read "${p.tokText(p.pos)}" in that test, so nothing was added.` };
			a.tests.push(test);
			return {
				kind: "test",
				payload: a,
				label: `add test ${test.id}`,
				words: test.words
			};
		} catch (e) {
			if (e instanceof ParseErr) return { refuse: `${e.message}. Nothing was added.` };
			throw e;
		}
	}
	for (const [re, kind] of [
		[/^(?:change|make|set|edit|update) the (?:loop|while|while loop|loop's) condition (?:to|as|into) (.+)$/i, "loop"],
		[/^(?:change|make|set|edit|update|replace) (?:the )?(?:(condition|assignment|statement|step|return|test)\s+)?(?:(?:on|of|at|in)\s+)?(?:(python|pseudocode|pseudo code)\s+)?line (\d+|\w+) (?:to|with|as|into) (.+)$/i, "line"],
		[/^delete (?:the )?(?:(python|pseudocode|pseudo code)\s+)?line (\d+|\w+)$/i, "delete"],
		[/^(?:add|insert|put) (.+?) after (?:the )?(?:(python|pseudocode|pseudo code)\s+)?line (\d+|\w+)$/i, "insert"],
		[/^after (?:the )?(?:(python|pseudocode|pseudo code)\s+)?line (\d+|\w+),?\s*(?:add|insert|put) (.+)$/i, "insert2"]
	]) {
		if (!(m = t.match(re))) continue;
		if (!base) return { refuse: "Dictate the algorithm first." };
		const a = clone$2(base);
		if (kind === "loop") {
			const loops = allStmts(a.body).filter((s) => s.k === "while");
			if (!loops.length) return { refuse: "There is no loop in your algorithm, so there is no loop condition to change." };
			if (loops.length > 1) return {
				refuse: `There are ${loops.length} loops. Say which: "change the condition on line N to ...".`,
				code: "ambiguous_reference"
			};
			return setCondition(a, loops[0], m[1]);
		}
		if (kind === "line") {
			const [, what, view, ln, text] = m;
			const ref = lineRef(a, view, lineNo(ln));
			if (typeof ref === "string") return { refuse: ref };
			const where = `${ref.view} line ${ref.n}`;
			if (ref.role === "header") return { refuse: `${where} is the function header. Changing the name or the inputs by a line edit is not supported; dictate "inputs are ..." instead.` };
			if (ref.role === "else") return { refuse: `${where} is an else: it has no condition or value to change.` };
			if (ref.role === "pass") return { refuse: `${where} is an empty block marker, not one of your steps.` };
			const s = findStmt(a.body, ref.stmt);
			const wantCond = what && /condition/i.test(what);
			const wantLeaf = what && /assignment|return/i.test(what);
			if (s.k === "if" || s.k === "while") {
				if (wantLeaf) return { refuse: `${where} is a condition, not an assignment.` };
				return setCondition(a, s, text);
			}
			if (wantCond) return { refuse: `${where} is not a condition.` };
			const parsed = parseSteps(text, a);
			if (typeof parsed === "string") return { refuse: `I could not read "${text}" as a step (${parsed}). Nothing was changed.` };
			if (parsed.stmts.length !== 1 || parsed.stmts[0].k === "if" || parsed.stmts[0].k === "while") return { refuse: `Line ${ref.n} is one step, and "${text}" is not a single assignment or return. Nothing was changed.` };
			const fresh = parsed.stmts[0];
			const list = containing(a.body, s.id);
			const at = list.findIndex((x) => x.id === s.id);
			list[at] = {
				...fresh,
				id: s.id
			};
			return {
				kind: "leaf",
				payload: withNext(a, parsed.next),
				stmt: s.id,
				label: `change ${where}`,
				words: text
			};
		}
		if (kind === "delete") {
			const [, view, ln] = m;
			const ref = lineRef(a, view, lineNo(ln));
			if (typeof ref === "string") return { refuse: ref };
			const where = `${ref.view} line ${ref.n}`;
			if (ref.role === "header") return { refuse: `${where} is the function header and is not deleted by voice.` };
			if (ref.role === "else" || ref.role === "pass") return { refuse: `${where} is not one of your steps. Delete the steps inside it instead.` };
			const s = findStmt(a.body, ref.stmt);
			const list = containing(a.body, s.id);
			list.splice(list.findIndex((x) => x.id === s.id), 1);
			return {
				kind: "delete",
				payload: a,
				stmt: s.id,
				label: `delete ${where}`,
				removed: allStmts([s]).length
			};
		}
		const [text, view, ln] = kind === "insert" ? [
			m[1],
			m[2],
			m[3]
		] : [
			m[3],
			m[1],
			m[2]
		];
		const ref = lineRef(a, view, lineNo(ln));
		if (typeof ref === "string") return { refuse: ref };
		const where = `${ref.view} line ${ref.n}`;
		const parsed = parseSteps(text, a);
		if (typeof parsed === "string") return { refuse: `I could not read "${text}" as steps (${parsed}). Nothing was added.` };
		if (ref.role === "header") a.body.unshift(...parsed.stmts);
		else if (ref.role === "else") findStmt(a.body, ref.stmt).orelse.unshift(...parsed.stmts);
		else if (ref.role === "pass") return { refuse: `${where} is an empty block marker. Say "after line ${ref.n - 1}" instead.` };
		else {
			const list = containing(a.body, ref.stmt);
			list.splice(list.findIndex((x) => x.id === ref.stmt) + 1, 0, ...parsed.stmts);
		}
		return {
			kind: "insert",
			payload: withNext(a, parsed.next),
			stmt: parsed.stmts[0].id,
			label: `add after ${where}`,
			words: text
		};
	}
}
function setCondition(a, s, text) {
	const c = parseCondition(text, a);
	if (typeof c === "string") return { refuse: `I could not read "${text}" as a condition (${c}). Nothing was changed.` };
	s.cond = c;
	s.words = oneLine(text);
	return {
		kind: "cond",
		payload: a,
		stmt: s.id,
		label: `change the condition of ${s.k === "while" ? "the loop" : "the if"}`,
		words: s.words
	};
}
function deriveViews(a) {
	return {
		pseudo: {
			kind: "pseudocode",
			lines: renderPseudo(a)
		},
		py: {
			kind: "python",
			lines: renderPython(a)
		},
		flow: {
			kind: "flowchart",
			scene: buildScene(a)
		}
	};
}
function locate(stmt, a, pseudo, py, scene) {
	const s = a ? findStmt(a.body, stmt) : void 0;
	const words = s ? s.k === "raw" ? s.text : s.words : "";
	const pl = pseudo.find((l) => l.stmt === stmt && l.role !== "else");
	const yl = py.find((l) => l.stmt === stmt && l.role !== "else");
	const b = scene.nodes.find((n) => n.stmt === stmt);
	return {
		stmt,
		words,
		pseudoLine: pl?.n,
		pseudoText: pl?.text.trim(),
		pyLine: yl?.n,
		pyText: yl?.text.trim(),
		box: b?.n,
		boxText: b?.text
	};
}
const locText = (l) => [
	l.pseudoLine ? `pseudocode line ${l.pseudoLine} "${l.pseudoText}"` : "",
	l.pyLine ? `Python line ${l.pyLine} "${l.pyText}"` : "",
	l.box ? `flowchart box ${l.box} "${l.boxText}"` : ""
].filter(Boolean).join(", ");
function compareViews(pseudo, py, scene) {
	const parsed = readViews(pseudo, py, scene);
	const conflicts = [];
	const NAME = {
		pseudocode: "The pseudocode",
		python: "The Python",
		flowchart: "The flowchart"
	};
	for (const e of parsed.errors) {
		const where = e.view === "flowchart" ? `flowchart box ${e.line}` : `${e.view === "python" ? "Python" : "pseudocode"} line ${e.line}`;
		conflicts.push({
			views: [e.view],
			detail: `${NAME[e.view]} could not be read back: ${e.message} (${where}).`,
			where: [where]
		});
	}
	const pairs = [];
	for (const [x, y] of [
		["pseudocode", "python"],
		["python", "flowchart"],
		["pseudocode", "flowchart"]
	]) {
		const A = parsed.cfgs[x];
		const B = parsed.cfgs[y];
		if (!A || !B) continue;
		const mismatches = compareCfg(A, B);
		pairs.push({
			a: x,
			b: y,
			mismatches
		});
	}
	const seen = /* @__PURE__ */ new Set();
	for (const p of pairs) for (const m of p.mismatches.slice(0, 2)) {
		const t = mismatchText(m, p.a, p.b);
		const key = `${m.a?.label}|${m.b?.label}|${m.kind}`;
		if (seen.has(key)) continue;
		seen.add(key);
		conflicts.push({
			views: [p.a, p.b],
			detail: `${t.detail}`,
			where: t.where
		});
	}
	const ref = parsed.cfgs.python ?? parsed.cfgs.pseudocode ?? parsed.cfgs.flowchart;
	const reach = ref ? ref.nodes.filter((n) => n.label !== "end" && !n.label.startsWith("start")).length : 0;
	return {
		ok: !conflicts.length && !!parsed.cfgs.pseudocode && !!parsed.cfgs.python && !!parsed.cfgs.flowchart,
		parsed,
		pairs,
		steps: reach,
		arrows: ref ? ref.edges.length : 0,
		conflicts
	};
}
function behave(alg, struct, pyLines, opts = {}) {
	const empty = {
		runs: [],
		pass: 0,
		fail: 0,
		budget: 0,
		suspects: []
	};
	if (hasUnread(alg)) return {
		state: "unread",
		...empty
	};
	const prog = struct.parsed.py;
	if (!prog) return {
		state: "noprogram",
		...empty
	};
	const runs = runSuite(prog, [...studentTests(alg.tests), ...aiTests()], opts);
	const lineToStmt = /* @__PURE__ */ new Map();
	for (const l of pyLines) if (l.stmt && l.role !== "else") lineToStmt.set(l.n, l.stmt);
	const order = allStmts(alg.body).map((s) => s.id);
	return {
		state: "ran",
		runs,
		suspects: localise(runs, lineToStmt, order, guardsOf(alg.body)),
		pass: runs.filter((r) => r.outcome === "pass").length,
		fail: runs.filter((r) => r.outcome === "fail").length,
		budget: runs.filter((r) => r.outcome === "budget").length
	};
}
function indexQuestion(alg, ids) {
	const used = /* @__PURE__ */ new Set();
	const scan = (e) => {
		if (!e) return;
		if (e.k === "index") {
			if (e.idx.k === "var") used.add(e.idx.name);
			scan(e.arr);
			scan(e.idx);
		} else if (e.k === "bin" || e.k === "and" || e.k === "or") {
			scan(e.l);
			scan(e.r);
		} else if (e.k === "neg" || e.k === "not") scan(e.e);
		else if (e.k === "len") scan(e.arg);
	};
	for (const s of allStmts(alg.body)) {
		if (s.k === "assign") scan(s.expr);
		if (s.k === "if" || s.k === "while") scan(s.cond);
		if (s.k === "return") scan(s.expr);
	}
	const bare = (e) => {
		if (!e) return void 0;
		if (e.k === "bin" && [
			"<",
			"<=",
			">",
			">=",
			"==",
			"!="
		].includes(e.op)) {
			for (const side of [e.l, e.r]) if (side.k === "var" && used.has(side.name)) return side.name;
			return;
		}
		if (e.k === "and" || e.k === "or") return bare(e.l) ?? bare(e.r);
		if (e.k === "not") return bare(e.e);
	};
	for (const id of ids) {
		const s = findStmt(alg.body, id);
		if (!s) continue;
		const n = s.k === "if" || s.k === "while" ? bare(s.cond) : void 0;
		if (n) return {
			name: n,
			stmt: id
		};
	}
}
const rank$2 = [
	"invalid",
	"conflict",
	"unchecked",
	"consistent",
	"verified"
];
const worst$2 = (checks) => checks.reduce((w, c) => rank$2.indexOf(c.verdict) < rank$2.indexOf(w) ? c.verdict : w, "verified");
const NOTATION_ONLY$2 = (mode, what) => ({
	checker: "notation.wellformed@1",
	verdict: "unchecked",
	detail: `${what} Content checks are off in ${mode} mode.`
});
function docFromNodes$1(all) {
	const alg = all.find((n) => n.type === TYPES$2.algorithm);
	const pseudo = all.find((n) => n.type === TYPES$2.pseudocode);
	const py = all.find((n) => n.type === TYPES$2.python);
	const flow = all.find((n) => n.type === TYPES$2.flowchart);
	return alg && pseudo && py && flow ? {
		alg,
		pseudo,
		py,
		flow
	} : void 0;
}
const docOf$2 = (store) => docFromNodes$1(store.all());
const structCache = /* @__PURE__ */ new WeakMap();
function structureOf(d) {
	const hit = structCache.get(d.py.payload);
	if (hit && hit.p === d.pseudo.payload && hit.f === d.flow.payload) return hit.r;
	const r = compareViews(d.pseudo.payload.lines, d.py.payload.lines, d.flow.payload.scene);
	structCache.set(d.py.payload, {
		p: d.pseudo.payload,
		f: d.flow.payload,
		r
	});
	return r;
}
const behCache = /* @__PURE__ */ new WeakMap();
function behaviourOf(d) {
	const hit = behCache.get(d.py.payload);
	if (hit && hit.a === d.alg.payload) return hit.r;
	const r = behave(d.alg.payload, structureOf(d), d.py.payload.lines);
	behCache.set(d.py.payload, {
		a: d.alg.payload,
		r
	});
	return r;
}
const quote$1 = (s) => `“${s}”`;
function suspectLines(d, b) {
	const alg = d.alg.payload;
	const top = b.suspects.slice(0, 2);
	const guards = guardsOf(alg.body);
	const parts = top.map((s, i) => {
		const loc = locate(s.stmt, alg, d.pseudo.payload.lines, d.py.payload.lines, d.flow.payload.scene);
		const g = guards.get(s.stmt);
		const gl = g ? locate(g.stmt, alg, d.pseudo.payload.lines, d.py.payload.lines, d.flow.payload.scene) : void 0;
		const said = loc.words ? ` You said ${quote$1(loc.words)}.` : "";
		const inside = gl ? ` It sits in the branch of ${gl.pseudoLine ? `pseudocode line ${gl.pseudoLine}` : "the condition"}${gl.pyLine ? ` / Python line ${gl.pyLine}` : ""}, where you said ${quote$1(gl.words)}.` : "";
		const stat = `Ochiai ${s.score.toFixed(2)}: used by ${s.ef} of ${b.fail} failing and ${s.ep} of ${b.pass} passing runs${s.tied ? "; tied with a neighbour in the ranking" : ""}`;
		return `${i === 0 ? "Most suspicious" : "Next"}: ${locText(loc)}.${said}${inside} (${stat}.)`;
	});
	const q = indexQuestion(alg, top.flatMap((s) => [s.stmt, guards.get(s.stmt)?.stmt].filter((x) => !!x)));
	let question;
	if (q) {
		const l = locate(q.stmt, alg, d.pseudo.payload.lines, d.py.payload.lines, d.flow.payload.scene);
		question = `You said "${q.name}" in ${quote$1(l.words)}. I kept it as the variable ${q.name} (the position), not as the item at ${q.name}. Which did you mean?`;
	}
	return {
		top,
		text: parts.join(" "),
		where: top.map((s) => `${d.alg.id}/stmt/${s.stmt}`),
		question
	};
}
function testChecks(d, b) {
	const id = d.alg.id;
	const alg = d.alg.payload;
	if (b.state === "unread") {
		const n = unreadOf(alg).length;
		return [{
			checker: "code.tests@1",
			verdict: "unchecked",
			detail: `${n} sentence${n === 1 ? " was" : "s were"} not understood, so the algorithm is incomplete and the tests were not run. Your words are kept exactly as typed (amber) and are in the review queue.`
		}];
	}
	if (b.state === "noprogram") return [{
		checker: "code.tests@1",
		verdict: "unchecked",
		detail: "The Python view could not be read back, so the tests were not run."
	}];
	const fails = b.runs.filter((r) => r.outcome === "fail");
	const ns = b.runs.filter((r) => r.label === "student").length;
	const na = b.runs.length - ns;
	const counts = `${ns} student test${ns === 1 ? "" : "s"}, ${na} AI test${na === 1 ? "" : "s"}`;
	if (fails.length) {
		const f = fails[0];
		const checks = [{
			checker: "code.tests@1",
			verdict: "conflict",
			detail: `Test failed (${f.label === "AI" ? "AI test, expected answer from a linear search" : "student test"}): ${describeTest(f)}: expected ${f.expected}, got ${f.got}.${f.unsorted ? " (This list is not sorted, so the test itself may be the problem.)" : ""} ${fails.length} of ${b.runs.length} tests failed (${counts})${b.budget ? `; ${b.budget} could not be decided within the step and time budget` : ""}.`,
			where: [`${id}/test/${f.id}`, ...b.suspects.slice(0, 1).map((s) => `${id}/stmt/${s.stmt}`)],
			question: f.label === "AI" ? `Which do you mean: is the expected answer ${f.expected} right for ${describeTest(f)}, or is the algorithm meant to behave differently?` : `Which do you mean: is the answer ${f.expected} you expected right, or is the algorithm meant to give ${f.got}?`
		}];
		if (b.suspects.length) {
			const s = suspectLines(d, b);
			checks.push({
				checker: "code.localise-ochiai@1",
				verdict: "unchecked",
				detail: `Heuristic, not a verdict (it ranks the steps failing runs used and passing runs did not; the fault may be elsewhere, or a step may be missing). ${s.text}`,
				where: s.where,
				question: s.question
			});
		}
		return checks;
	}
	if (b.budget) return [{
		checker: "code.tests@1",
		verdict: "unchecked",
		detail: `${b.pass} of ${b.runs.length} tests passed and ${b.budget} could not be decided within the step and time budget, so nothing is claimed (${counts}).`
	}];
	return [{
		checker: "code.tests@1",
		verdict: "consistent",
		detail: `${b.pass} tests passed (${counts}). Passing tests do not prove the algorithm is correct. The code was run by an in-browser interpreter of a Python subset, not by CPython. ${ORACLE_NOTE}`
	}];
}
function structureCheck(s) {
	if (s.ok) return {
		checker: "code.cfg-compare@1",
		verdict: "verified",
		detail: `Structure agrees: the pseudocode, the Python and the flowchart were each read back from their own text or boxes, and their control-flow graphs match (${s.steps} steps, ${s.arrows} arrows). This says the three views agree with each other. It does not say the algorithm is right.`
	};
	const first = s.conflicts[0];
	return {
		checker: "code.cfg-compare@1",
		verdict: "conflict",
		detail: `The views disagree (${first.views.length === 2 ? `${first.views[0]} and ${first.views[1]}` : first.views[0]}). ${first.detail}${s.conflicts.length > 1 ? ` ${s.conflicts.length - 1} more disagreement${s.conflicts.length === 2 ? "" : "s"} found.` : ""}`,
		where: first.where,
		question: first.views.length === 2 ? "Which do you mean? Nothing was changed." : "Re-derive the views from your words?"
	};
}
function validateCode(node, store) {
	const mode = store.mode;
	const content = can(mode, "consistency_feedback");
	const doc = docOf$2(store);
	let checks = [];
	switch (node.type) {
		case TYPES$2.raw:
			checks = [{
				checker: "parser@1",
				verdict: "unchecked",
				detail: `Kept exactly as typed: ${node.payload.reason}. It is in the review queue.`
			}];
			break;
		case TYPES$2.algorithm: {
			const a = node.payload;
			if (!content || !doc) {
				const n = unreadOf(a).length;
				checks = [NOTATION_ONLY$2(mode, `${allStmts(a.body).length} steps kept as said.${n ? ` ${n} unread sentence${n === 1 ? " is" : "s are"} kept as typed and in the review queue.` : ""}`)];
				break;
			}
			checks = [structureCheck(structureOf(doc)), ...testChecks(doc, behaviourOf(doc))];
			break;
		}
		case TYPES$2.pseudocode:
		case TYPES$2.python:
		case TYPES$2.flowchart: {
			const label = node.type === TYPES$2.pseudocode ? "pseudocode" : node.type === TYPES$2.python ? "Python" : "flowchart";
			if (!content || !doc) {
				checks = [NOTATION_ONLY$2(mode, `The ${label} is laid out from the steps you said.`)];
				break;
			}
			const fresh = deriveViews(doc.alg.payload);
			const want = node.type === TYPES$2.pseudocode ? fresh.pseudo : node.type === TYPES$2.python ? fresh.py : fresh.flow;
			if (canonical(want) !== canonical(node.payload)) {
				checks = [{
					checker: "code.projection@1",
					verdict: "conflict",
					detail: `The ${label} is not what your algorithm produces any more.`,
					where: [`${node.id}`, `${doc.alg.id}`],
					question: "Re-derive it from the algorithm?"
				}];
				break;
			}
			const s = structureOf(doc);
			const mine = node.type === TYPES$2.pseudocode ? "pseudocode" : node.type === TYPES$2.python ? "python" : "flowchart";
			const bad = s.conflicts.filter((c) => c.views.includes(mine));
			checks = bad.length ? [{
				checker: "code.cfg-compare@1",
				verdict: "conflict",
				detail: `The ${label} disagrees with another view. ${bad[0].detail}`,
				where: bad[0].where,
				question: "Which do you mean? Nothing was changed."
			}] : [{
				checker: "code.cfg-compare@1",
				verdict: s.ok ? "verified" : "unchecked",
				detail: s.ok ? `The ${label} is exactly what your algorithm produces, and its control-flow graph, read back from its own text, matches the other two views. That says the views agree, not that the algorithm is right.` : `The ${label} matches your algorithm, but the other views could not all be read back.`
			}];
			break;
		}
	}
	return {
		status: checks.length ? worst$2(checks) : "unchecked",
		checks
	};
}
const refOf$1 = (e) => ({
	id: e.seq,
	span: [0, e.text.length]
});
const TRANSFORM$1 = "T1";
const same$2 = (a, b) => canonical(a) === canonical(b);
function planInsert$1(store, a, ref) {
	const ids = {
		alg: newId("n"),
		pseudo: newId("n"),
		py: newId("n"),
		flow: newId("n")
	};
	const v = deriveViews(a);
	const mk = (key, type, payload, names, role, amber) => makeNode({
		id: ids[key],
		type,
		role,
		payload,
		spoken_names: [...names],
		derived_from: key === "alg" ? [] : [ids.alg],
		source: {
			utterances: [ref],
			transform: TRANSFORM$1
		},
		amber: amber || void 0
	}, store);
	const nodes = [
		mk("alg", TYPES$2.algorithm, a, NAMES$1.algorithm, "claims", hasUnread(a)),
		mk("pseudo", TYPES$2.pseudocode, v.pseudo, NAMES$1.pseudocode, "projection.pseudocode"),
		mk("py", TYPES$2.python, v.py, NAMES$1.python, "projection.python"),
		mk("flow", TYPES$2.flowchart, v.flow, NAMES$1.flowchart, "projection.flowchart")
	];
	const label = [
		"dictate the algorithm",
		"derive the pseudocode",
		"derive the Python",
		"derive the flowchart"
	];
	return nodes.map((node, i) => ({
		kind: "insert",
		target: node.id,
		node,
		transform: TRANSFORM$1,
		actor: i === 0 ? "student" : "system",
		label: label[i]
	}));
}
function planUpdate$1(doc, next, ref, label) {
	const src = {
		utterances: [...doc.alg.source.utterances, ref],
		transform: TRANSFORM$1
	};
	const specs = [{
		kind: "replace_subtree",
		target: doc.alg.id,
		after: next,
		transform: TRANSFORM$1,
		actor: "student",
		label
	}, {
		kind: "set_attr",
		target: doc.alg.id,
		attr: "source",
		after: src,
		transform: TRANSFORM$1,
		actor: "student",
		label: "record words as source"
	}];
	const amber = hasUnread(next) || void 0;
	if (!!amber !== !!doc.alg.amber) specs.push({
		kind: "set_attr",
		target: doc.alg.id,
		attr: "amber",
		after: amber,
		transform: TRANSFORM$1,
		actor: "student",
		label: amber ? "flag unread words" : "unread words resolved"
	});
	const v = deriveViews(next);
	const rederived = [];
	for (const [n, payload, name] of [
		[
			doc.pseudo,
			v.pseudo,
			"pseudocode"
		],
		[
			doc.py,
			v.py,
			"Python"
		],
		[
			doc.flow,
			v.flow,
			"flowchart"
		]
	]) {
		if (!same$2(n.payload, payload)) {
			specs.push({
				kind: "replace_subtree",
				target: n.id,
				after: payload,
				transform: TRANSFORM$1,
				actor: "system",
				label: `re-derive the ${name}`
			});
			rederived.push(n.id);
		}
		specs.push({
			kind: "set_attr",
			target: n.id,
			attr: "source",
			after: src,
			transform: TRANSFORM$1,
			actor: "system",
			label: `sources of the ${name}`
		});
	}
	return {
		specs,
		changed: [doc.alg.id],
		rederived
	};
}
function compileCode(text, entry, store) {
	const doc = docOf$2(store);
	const r = addDictation$2(doc?.alg.payload, text);
	if (typeof r === "string") {
		const node = makeNode({
			type: TYPES$2.raw,
			role: "raw",
			payload: {
				kind: "raw",
				text,
				reason: r
			},
			spoken_names: [...NAMES$1.raw],
			source: {
				utterances: [refOf$1(entry)],
				transform: "T0"
			},
			amber: true,
			confidence: { parse: 0 }
		}, store);
		return [{
			kind: "insert",
			target: node.id,
			node,
			transform: "T0",
			actor: "student",
			label: "keep unread words"
		}];
	}
	return doc ? planUpdate$1(doc, r, refOf$1(entry), "add to the algorithm").specs : planInsert$1(store, r, refOf$1(entry));
}
function replay$1(refs, ctx) {
	let a;
	let last = 0;
	for (const ref of refs) {
		const e = ctx.entry(ref.id);
		if (!e || ref.id <= last || ref.span[0] !== 0 || ref.span[1] !== e.text.length) return "its sources are not cited whole and in order";
		last = ref.id;
		if (e.kind === "dictation") {
			const r = addDictation$2(a, e.text);
			if (typeof r === "string") return `Layer A #${e.seq} does not compile (${r})`;
			a = r;
		} else if (e.kind === "command") {
			const r = applyCodeCommand(normaliseCommand(entryBody(e)), a);
			if (!r || "refuse" in r) return `Layer A #${e.seq} is not an edit that applies here`;
			a = r.payload;
		} else return `Layer A #${e.seq} is neither dictation nor a command`;
	}
	return a ?? "it cites no words";
}
const groundAlg = (node, ctx) => {
	const a = replay$1(node.source.utterances, ctx);
	if (typeof a === "string") return a;
	return {
		payload: a,
		spoken_names: NAMES$1.algorithm,
		role: "claims",
		amber: hasUnread(a)
	};
};
const groundDerived$1 = (key) => (node, ctx) => {
	const alg = ctx.nodes().find((n) => n.type === TYPES$2.algorithm);
	if (!alg) return "the algorithm it is derived from is missing";
	if (canonical(node.derived_from) !== canonical([alg.id])) return "its derived_from edge is not the algorithm";
	if (canonical(node.source.utterances) !== canonical(alg.source.utterances)) return "its sources are not the sources of the algorithm";
	const a = replay$1(alg.source.utterances, ctx);
	if (typeof a === "string") return a;
	const v = deriveViews(a);
	const names = key === "pseudo" ? NAMES$1.pseudocode : key === "py" ? NAMES$1.python : NAMES$1.flowchart;
	return {
		payload: key === "pseudo" ? v.pseudo : key === "py" ? v.py : v.flow,
		spoken_names: names,
		role: `projection.${key === "pseudo" ? "pseudocode" : key === "py" ? "python" : "flowchart"}`
	};
};
const groundRaw$1 = (node, ctx) => {
	const p = node.payload;
	const e = ctx.entry(node.source.utterances[0]?.id ?? -1);
	if (!e || e.kind !== "dictation" || e.text !== p.text) return "its text is not the words it cites";
	if (![void 0, ctx.nodes().find((n) => n.type === TYPES$2.algorithm)?.payload].map((c) => addDictation$2(c, e.text)).find((r) => typeof r === "string" && r === p.reason)) return "those words do compile, so they would not be kept raw";
	return {
		payload: p,
		spoken_names: NAMES$1.raw,
		role: "raw",
		amber: true,
		confidence: { parse: 0 }
	};
};
const CODE_GROUNDING = {
	[TYPES$2.algorithm]: groundAlg,
	[TYPES$2.pseudocode]: groundDerived$1("pseudo"),
	[TYPES$2.python]: groundDerived$1("py"),
	[TYPES$2.flowchart]: groundDerived$1("flow"),
	[TYPES$2.raw]: groundRaw$1
};

// web/src/demos/codeModule.ts
const cap$2 = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const quote = (s) => `“${s}”`;
const CMP_WORD = {
	"<": "is less than",
	"<=": "is at most",
	">": "is greater than",
	">=": "is at least",
	"==": "equals",
	"!=": "is not equal to"
};
const PREC = (e) => e.k === "or" ? 1 : e.k === "and" ? 2 : e.k === "not" ? 3 : e.k === "bin" ? e.op in CMP_WORD ? 4 : e.op === "+" || e.op === "-" ? 5 : 6 : e.k === "neg" ? 7 : 9;
function sayExpr(e, min = 0) {
	const s = sayRaw(e);
	return PREC(e) < min ? `open bracket ${s} close bracket` : s;
}
function sayRaw(e) {
	switch (e.k) {
		case "num": return String(e.v);
		case "var": return e.name;
		case "bool": return e.v ? "true" : "false";
		case "none": return "none";
		case "len": return `the length of ${sayExpr(e.arg, 9)}`;
		case "index": return `${sayExpr(e.arr, 9)} at ${sayExpr(e.idx, 9)}`;
		case "neg": return `minus ${sayExpr(e.e, 7)}`;
		case "not": return `not ${sayExpr(e.e, 3)}`;
		case "and": return `${sayExpr(e.l, 2)} and ${sayExpr(e.r, 3)}`;
		case "or": return `${sayExpr(e.l, 1)} or ${sayExpr(e.r, 2)}`;
		case "bin":
			if (e.op in CMP_WORD) return `${sayExpr(e.l, 5)} ${CMP_WORD[e.op]} ${sayExpr(e.r, 5)}`;
			if (e.op === "+") return `${sayExpr(e.l, 5)} plus ${sayExpr(e.r, 6)}`;
			if (e.op === "-") return `${sayExpr(e.l, 5)} minus ${sayExpr(e.r, 6)}`;
			if (e.op === "*") return `${sayExpr(e.l, 6)} times ${sayExpr(e.r, 7)}`;
			if (e.op === "/") return `${sayExpr(e.l, 6)} divided by ${sayExpr(e.r, 7)}`;
			if (e.op === "//") return `floor of ${sayExpr(e.l, 5)} divided by ${sayExpr(e.r, 7)}`;
			return `${sayExpr(e.l, 6)} mod ${sayExpr(e.r, 7)}`;
	}
}
function sayLine(l, a, view) {
	if (l.role === "header") return `${view === "Python" ? "define" : "function"} ${a.name} with ${a.params.length ? `inputs ${listWords(a.params)}` : "no inputs"}`;
	if (l.role === "pass") return "do nothing";
	const s = l.stmt ? findStmt(a.body, l.stmt) : void 0;
	if (l.role === "else") return "else";
	if (!s) return l.text.trim();
	const elif = /^\s*(elif|ELSE IF)\b/.test(l.text);
	switch (s.k) {
		case "assign": return `${s.name} gets ${sayExpr(s.expr)}`;
		case "return": return s.expr ? `return ${sayExpr(s.expr)}` : "return";
		case "raw": return `unread words, kept as typed: ${quote(s.text)}`;
		case "while": return `while ${sayExpr(s.cond)}`;
		case "if": return `${elif ? "else if" : "if"} ${sayExpr(s.cond)}`;
	}
}
const linesSpeech = (lines, a, view) => lines.map((l) => `Line ${l.n}: ${sayLine(l, a, view)}.`).join(" ");
function describeAlgorithm(p, level) {
	const steps = allStmts(p.body);
	const loops = steps.filter((s) => s.k === "while").length;
	const ifs = steps.filter((s) => s.k === "if").length;
	const un = unreadOf(p);
	const head = `The algorithm: ${p.title}, ${p.params.length ? `with inputs ${listWords(p.params)}` : "with no inputs stated"}, ${steps.length} step${steps.length === 1 ? "" : "s"} in your words${p.tests.length ? `, and ${p.tests.length} test${p.tests.length === 1 ? "" : "s"} of your own` : ""}.`;
	const unread = un.length ? ` ${un.length} sentence${un.length === 1 ? " was" : "s were"} not understood and ${un.length === 1 ? "is" : "are"} kept as typed, so the algorithm is incomplete: ${un.map((u) => quote(u.text)).join("; ")}.` : "";
	if (level === "structural") return `${head} ${loops} loop${loops === 1 ? "" : "s"}, ${ifs} decision${ifs === 1 ? "" : "s"}.${unread}`;
	if (level === "brief") return `${head}${unread}`;
	return `${head} ${steps.map((s, i) => `Step ${i + 1}, you said ${quote(s.k === "raw" ? s.text : s.words)}.`).join(" ")}${p.tests.length ? ` Your tests: ${p.tests.map((t) => quote(t.words)).join("; ")}.` : ""}${unread}`;
}
function describeCode(node, level, store) {
	const alg = docOf$2(store)?.alg.payload;
	switch (node.type) {
		case TYPES$2.algorithm: return describeAlgorithm(node.payload, level);
		case TYPES$2.pseudocode:
		case TYPES$2.python: {
			const p = node.payload;
			const view = node.type === TYPES$2.python ? "Python" : "pseudocode";
			const name = view === "Python" ? "The Python" : "The pseudocode";
			if (!alg) return `${name}, ${p.lines.length} lines.`;
			const loops = p.lines.filter((l) => l.role === "cond" && /^\s*(while|WHILE)\b/.test(l.text)).length;
			const ifs = p.lines.filter((l) => l.role === "cond" && /^\s*(if|IF|elif|ELSE IF)\b/.test(l.text)).length;
			if (level === "structural") return `${name}: ${p.lines.length} lines, ${loops} loop${loops === 1 ? "" : "s"}, ${ifs} decision${ifs === 1 ? "" : "s"}.`;
			return `${name}, ${p.lines.length} lines. ${linesSpeech(p.lines, alg, view)}`;
		}
		case TYPES$2.flowchart: return `The flowchart. ${describeScene(node.payload.scene, level)}`;
		case TYPES$2.raw: {
			const p = node.payload;
			return `The unread text: kept exactly as typed, "${p.text}". ${p.reason}.`;
		}
	}
	return node.type;
}
const snap = (d) => d ? {
	pseudo: d.pseudo.payload,
	py: d.py.payload,
	flow: d.flow.payload,
	tests: d.alg.payload.tests
} : void 0;
function snapOf(ns) {
	const by = (t) => ns.find((n) => n.type === t);
	const [alg, p, y, f] = [
		by(TYPES$2.algorithm),
		by(TYPES$2.pseudocode),
		by(TYPES$2.python),
		by(TYPES$2.flowchart)
	];
	if (!alg || !p || !y || !f) return { ids: [] };
	return {
		views: {
			pseudo: p.payload,
			py: y.payload,
			flow: f.payload,
			tests: alg.payload.tests
		},
		ids: [
			alg.id,
			p.id,
			y.id,
			f.id
		]
	};
}
function codeDiff(before, after) {
	const [b, a] = [snapOf(before), snapOf(after)];
	return {
		say: b.views || a.views ? readChanged$1(b.views, a.views) : "",
		covers: [...b.ids, ...a.ids]
	};
}
function diffText(a, b, view) {
	const key = (l) => l.stmt ? `${l.stmt}:${l.role}` : `-${l.role}`;
	const old = new Map(a.map((l) => [key(l), l]));
	const now = new Map(b.map((l) => [key(l), l]));
	const out = [];
	for (const l of b) {
		const o = old.get(key(l));
		if (!o) out.push(`${view} line ${l.n} is new: "${l.text.trim()}".`);
		else if (o.text.trim() !== l.text.trim()) out.push(`${view} line ${l.n} was "${o.text.trim()}" and is now "${l.text.trim()}".`);
	}
	for (const l of a) if (!now.has(key(l))) out.push(`${view} line ${l.n} ("${l.text.trim()}") is gone.`);
	return out;
}
function diffBoxes(a, b) {
	const old = new Map(a.scene.nodes.filter((n) => n.stmt).map((n) => [n.stmt, n]));
	const out = [];
	for (const n of b.scene.nodes) {
		if (!n.stmt) continue;
		const o = old.get(n.stmt);
		if (!o) out.push(`Flowchart box ${n.n} is new: "${n.text}".`);
		else if (o.text !== n.text) out.push(`Flowchart box ${n.n} was "${o.text}" and is now "${n.text}".`);
	}
	const now = new Set(b.scene.nodes.map((n) => n.stmt));
	for (const n of a.scene.nodes) if (n.stmt && !now.has(n.stmt)) out.push(`Flowchart box "${n.text}" is gone.`);
	return out;
}
function readChanged$1(before, after) {
	if (!after) return "The algorithm is gone.";
	if (!before) return "The algorithm is new.";
	const parts = [
		...diffText(before.pseudo.lines, after.pseudo.lines, "Pseudocode"),
		...diffText(before.py.lines, after.py.lines, "Python"),
		...diffBoxes(before.flow, after.flow)
	];
	const [was, is] = [before.tests ?? [], after.tests ?? []];
	for (const t of is) if (!was.some((x) => x.id === t.id)) parts.push(`Your test ${quote(t.words)} is there now.`);
	for (const t of was) if (!is.some((x) => x.id === t.id)) parts.push(`Your test ${quote(t.words)} is gone.`);
	if (!parts.length) return "Nothing in the three views changed.";
	const moved = before.pseudo.lines.length !== after.pseudo.lines.length ? " Later lines were renumbered." : "";
	return `${parts.join(" ")}${moved}`;
}
const find = (checks, prefix) => checks.find((c) => c.checker.startsWith(prefix));
function checkSpeech(store) {
	if (!can(store.mode, "consistency_feedback")) return void 0;
	const alg = docOf$2(store)?.alg;
	if (!alg) return void 0;
	const checks = alg.validation.checks;
	const structure = find(checks, "code.cfg-compare");
	const tests = find(checks, "code.tests");
	const loc = find(checks, "code.localise");
	const parts = [];
	if (structure) parts.push(structure.verdict === "verified" ? "Structure: Verified, the three views agree (they do not say the algorithm is right)." : `Structure: ${VERDICT_WORD[structure.verdict]}. ${structure.detail} ${structure.question ?? ""}`.trim());
	if (tests) parts.push(`Tests: ${VERDICT_WORD[tests.verdict]}. ${tests.detail}`);
	if (tests?.question) parts.push(tests.question);
	if (loc) parts.push(loc.detail);
	if (loc?.question) parts.push(loc.question);
	const question = checks.some((c) => c.verdict === "conflict") || !!loc?.question;
	return {
		say: parts.join(" "),
		question
	};
}
const NOTATION_NOTE$1 = (mode) => `Notation checks only in ${mode} mode: no tests, no feedback.`;
const noDoc$1 = () => ({
	ok: false,
	say: "Dictate the algorithm first.",
	politeness: "polite",
	kind: "error"
});
const lastEntry$2 = (store) => store.ledger.all()[store.ledger.all().length - 1];
function lineNumber(w) {
	return /^\d+$/.test(w) ? parseInt(w, 10) : toInt(w);
}
function readLine(t, engine) {
	const m = t.match(/^(?:read|go to)(?: back)? (?:the )?(?:(python|pseudocode|pseudo code) )?line (\d+|\w+)(?: (?:slowly|in detail|detailed|structurally|briefly))?$/i);
	if (!m) return void 0;
	const doc = docOf$2(engine.store);
	if (!doc) return noDoc$1();
	const view = /python/i.test(m[1] ?? "") ? "Python" : "pseudocode";
	const lines = view === "Python" ? doc.py.payload.lines : doc.pseudo.payload.lines;
	const n = lineNumber(m[2]);
	if (!Number.isFinite(n) || n < 1 || n > lines.length) return {
		ok: false,
		say: `There is no ${view} line ${m[2]}: it has ${lines.length} lines.`,
		politeness: "polite",
		kind: "error",
		code: "ambiguous_reference"
	};
	const l = lines[n - 1];
	const other = (view === "Python" ? doc.pseudo.payload.lines : doc.py.payload.lines).find((x) => x.stmt === l.stmt && x.role === l.role);
	const box = doc.flow.payload.scene.nodes.find((b) => b.stmt === l.stmt);
	const s = l.stmt ? findStmt(doc.alg.payload.body, l.stmt) : void 0;
	const alg = doc.alg.payload;
	let say = `${cap$2(view)} line ${n}: ${sayLine(l, alg, view)}.`;
	say += ` In ${view === "Python" ? "the pseudocode" : "Python"} that is ${other ? `line ${other.n}` : "not shown"}${l.role === "else" ? " (the else)" : ""}`;
	say += l.role === "header" ? ", and the flowchart starts at box 1." : box ? `, and in the flowchart it is box ${box.n}.` : l.role === "else" ? ", and in the flowchart it is the no arrow of the decision above." : ".";
	if (s) say += ` You said ${quote(s.k === "raw" ? s.text : s.words)}.`;
	engine.store.lastTouched = doc.alg.id;
	return {
		ok: true,
		say,
		politeness: "polite",
		kind: "command"
	};
}
function editResult(engine, label, before, extraSay = "") {
	const store = engine.store;
	const change = store.lastChange;
	const doc = docOf$2(store);
	let say = `${label} ${readChanged$1(before, snap(doc))}`;
	const mode = store.mode;
	if (!can(mode, "consistency_feedback")) return {
		ok: true,
		say: `${say} ${NOTATION_NOTE$1(mode)}${extraSay}`,
		politeness: "polite",
		kind: "command",
		change
	};
	const c = checkSpeech(store);
	if (c) say += ` ${c.say}`;
	return {
		ok: true,
		say: `${say}${extraSay}`,
		politeness: c?.question ? "assertive" : "polite",
		kind: c?.question ? "question" : "command",
		change
	};
}
function runReport(engine) {
	requireCap(engine.mode, "consistency_feedback", "Running the tests");
	const doc = docOf$2(engine.store);
	if (!doc) return noDoc$1();
	const c = checkSpeech(engine.store);
	return {
		ok: true,
		say: `${`Ran the tests in the in-browser interpreter, which runs a Python subset and is not CPython. Your own tests: ${doc.alg.payload.tests.length}. AI tests, labelled AI: their expected answers come from a plain linear search.`} ${c.say}`,
		politeness: c.question ? "assertive" : "polite",
		kind: c.question ? "question" : "command"
	};
}
function codeCommand(t, engine) {
	const store = engine.store;
	const doc = docOf$2(store);
	let m;
	if ((m = t.match(/^delete (.+)$/i)) && !/^(everything|all|the whole answer)$/i.test(m[1]) && !/\bline\b/i.test(m[1])) {
		const node = engine.resolve(m[1]);
		if (doc && node && [
			doc.alg.id,
			doc.pseudo.id,
			doc.py.id,
			doc.flow.id
		].includes(node.id)) return {
			ok: false,
			say: `${cap$2(node.spoken_names[0])} is linked to the rest of the algorithm, so it is not deleted on its own. Say "delete everything" to remove it all, or "delete line N" for one step.`,
			politeness: "polite",
			kind: "error"
		};
	}
	if (doc) {
		const before = snap(doc);
		const u = engine.undoStep(t);
		if (u && "ok" in u) return u;
		if (u) return editResult(engine, u.label, before, docOf$2(store) || u.redo ? "" : " Say redo to bring it back.");
	}
	if (/^(?:run|rerun|re-run|execute) (?:the |my |all |ai |the ai |the student )?(?:tests?|test suite|checks?)$/i.test(t) || /^(?:check my answer|check|test it|run it)$/i.test(t) || /^(?:where is|what is|show me|which line is)(?: the)?\s*(?:bug|fault|problem|failure|wrong|suspicious)(?:.*)?$/i.test(t) || /^explain the failure$/i.test(t)) {
		requireCap(engine.mode, "consistency_feedback", /check/i.test(t) ? "Checking your answer" : "Running the tests");
		return runReport(engine);
	}
	const rl = readLine(t, engine);
	if (rl) return rl;
	if (!doc && /^read(?: back)? (?:the )?(?:pseudo ?code|python(?: code)?|code|flow ?chart|flow diagram|algorithm)/i.test(t)) return noDoc$1();
	if (m = t.match(/^export(?: (?:it|this|the))?(?: as)?(?: the)? (python(?: file)?|py|code|html|printable|print(?: view)?|all three views|page)$/i)) {
		if (!doc) return noDoc$1();
		const html = /html|print|three|page/i.test(m[1]);
		const lines = doc.py.payload.lines.length;
		return html ? {
			ok: true,
			say: `The print page is ready: pseudocode, Python and the flowchart with its text description, from the same steps. It holds your answer only, with no test results. Use the Export HTML button to download it.`,
			politeness: "polite",
			kind: "command"
		} : {
			ok: true,
			say: `The Python file is ready: ${lines} lines, exactly the Python shown, in ${doc.alg.payload.name}.py. Use the Export Python button to download it.`,
			politeness: "polite",
			kind: "command"
		};
	}
	const edit = applyCodeCommand(t, doc?.alg.payload);
	if (edit) {
		if ("refuse" in edit) return {
			ok: false,
			say: edit.refuse,
			politeness: "polite",
			kind: "error",
			code: edit.code
		};
		const entry = lastEntry$2(store);
		const run = () => {
			const fresh = docOf$2(store);
			const before = snap(fresh);
			const plan = planUpdate$1(fresh, edit.payload, {
				id: entry.seq,
				span: [0, entry.text.length]
			}, edit.label);
			const change = store.apply(plan.specs, edit.label);
			store.lastChange = {
				...change,
				nodes: plan.changed,
				refreshed: plan.rederived
			};
			if (edit.kind === "test") {
				const test = edit.payload.tests[edit.payload.tests.length - 1];
				return editResult(engine, `Saved your test (a student test): list ${test.items.length ? `[${test.items.join(", ")}]` : "empty"}, find ${test.target}, expect ${test.expect}.`, before, can(store.mode, "consistency_feedback") ? "" : " It is stored with your words and is not run in this mode.");
			}
			const said = edit.words ? ` You said ${quote(edit.words)}.` : "";
			return editResult(engine, `Done: ${edit.label}.${said}`, before);
		};
		if (edit.kind === "delete" && (edit.removed ?? 0) > 1) {
			engine.pendingConfirm = {
				say: `This deletes ${edit.removed} steps of your algorithm. Say yes to confirm.`,
				run
			};
			return {
				ok: true,
				say: engine.pendingConfirm.say,
				politeness: "assertive",
				kind: "confirm"
			};
		}
		return run();
	}
}
function codeAfterDictation(change, engine) {
	const store = engine.store;
	const raw = change.nodes.map((id) => store.get(id)).find((n) => n?.type === TYPES$2.raw);
	if (raw) return {
		ok: true,
		say: `I could not read that: ${raw.payload.reason}. Your words are kept exactly as typed (amber) and added to the review queue. Nothing was guessed and no algorithm was made.`,
		politeness: "polite",
		kind: "dictation",
		change
	};
	const doc = docOf$2(store);
	if (!doc) return void 0;
	const a = doc.alg.payload;
	const steps = allStmts(a.body);
	const un = unreadOf(a);
	const old = store.ops().filter((o) => o.group === change.group).find((o) => o.kind === "replace_subtree" && o.target === doc.alg.id)?.before;
	const addedTests = a.tests.length - (old?.tests.length ?? 0);
	const addedSteps = steps.length - (old ? allStmts(old.body).length : 0);
	let head = old ? `Added ${addedSteps} step${addedSteps === 1 ? "" : "s"}${addedTests ? ` and ${addedTests} test${addedTests === 1 ? "" : "s"}` : ""} to the algorithm. It has ${steps.length} step${steps.length === 1 ? "" : "s"} now.` : `Saved the algorithm ${quote(a.title)}${a.params.length ? ` with inputs ${listWords(a.params)}` : " (no inputs were stated)"}: ${steps.length} step${steps.length === 1 ? "" : "s"}. The pseudocode, the Python and the flowchart are three views of those same steps.`;
	if (un.length) head += ` ${un.length} sentence${un.length === 1 ? "" : "s"} could not be read and ${un.length === 1 ? "is" : "are"} kept exactly as typed (amber, in the review queue). The algorithm is INCOMPLETE: nothing was guessed and no step was added for you.`;
	if (!can(engine.mode, "consistency_feedback")) return {
		ok: true,
		say: `${head} ${NOTATION_NOTE$1(engine.mode)}`,
		politeness: "polite",
		kind: "dictation",
		change
	};
	const c = checkSpeech(store);
	return {
		ok: true,
		say: `${head} ${c?.say ?? ""}`.trim(),
		politeness: c?.question || un.length ? "assertive" : "polite",
		kind: c?.question ? "question" : "dictation",
		change
	};
}
const codeModule = {
	id: "code",
	compile: compileCode,
	validatorPrefix: ["code."],
	validator: validateCode,
	describe: describeCode,
	command: codeCommand,
	grounding: CODE_GROUNDING,
	afterDictation: codeAfterDictation,
	diff: codeDiff
};

// web/src/demos/music.ts
const gcd = (a, b) => b ? gcd(b, a % b) : Math.abs(a);
const rat = (n, d = 1) => {
	const g = gcd(n, d) || 1;
	return [n / g, d / g];
};
const ratAdd = (a, b) => rat(a[0] * b[1] + b[0] * a[1], a[1] * b[1]);
const ratSub = (a, b) => rat(a[0] * b[1] - b[0] * a[1], a[1] * b[1]);
const ratCmp = (a, b) => a[0] * b[1] - b[0] * a[1];
const ratNum = (a) => a[0] / a[1];
const ratStr = (a) => {
	if (a[1] === 1) return String(a[0]);
	const whole = Math.floor(a[0] / a[1]);
	const rest = a[0] - whole * a[1];
	return whole ? `${whole} ${rest}/${a[1]}` : `${rest}/${a[1]}`;
};
const ratMin = (a, b) => ratCmp(a, b) <= 0 ? a : b;
const ratMax = (a, b) => ratCmp(a, b) >= 0 ? a : b;
const ZERO$1 = [0, 1];
const ONE = [1, 1];
const SEMITONE = {
	S: 0,
	R1: 1,
	R2: 2,
	R3: 3,
	G1: 2,
	G2: 3,
	G3: 4,
	M1: 5,
	M2: 6,
	P: 7,
	D1: 8,
	D2: 9,
	D3: 10,
	N1: 9,
	N2: 10,
	N3: 11
};
const LONG_NAME = {
	S: "Sa",
	R1: "Ri1",
	R2: "Ri2",
	R3: "Ri3",
	G1: "Ga1",
	G2: "Ga2",
	G3: "Ga3",
	M1: "Ma1",
	M2: "Ma2",
	P: "Pa",
	D1: "Da1",
	D2: "Da2",
	D3: "Da3",
	N1: "Ni1",
	N2: "Ni2",
	N3: "Ni3"
};
const SWARA_OK = (letter, n) => {
	const L = letter.toUpperCase();
	if (L === "S" || L === "P") return n ? void 0 : L;
	const max = L === "M" ? 2 : 3;
	if (!"RGMDN".includes(L) || !n || +n < 1 || +n > max) return void 0;
	return `${L}${n}`;
};
const SPELL = [
	{
		letter: "C",
		acc: ""
	},
	{
		letter: "D",
		acc: "b"
	},
	{
		letter: "D",
		acc: ""
	},
	{
		letter: "E",
		acc: "b"
	},
	{
		letter: "E",
		acc: ""
	},
	{
		letter: "F",
		acc: ""
	},
	{
		letter: "F",
		acc: "#"
	},
	{
		letter: "G",
		acc: ""
	},
	{
		letter: "A",
		acc: "b"
	},
	{
		letter: "A",
		acc: ""
	},
	{
		letter: "B",
		acc: "b"
	},
	{
		letter: "B",
		acc: ""
	}
];
const CANON = [
	"S",
	"R1",
	"R2",
	"G2",
	"G3",
	"M1",
	"M2",
	"P",
	"D1",
	"D2",
	"N2",
	"N3"
];
const ALIASES = {
	2: "G1",
	3: "R3",
	9: "N1",
	10: "D3"
};
const ACC_SYMBOL = {
	"": "",
	"#": "♯",
	b: "♭"
};
const RAGAS = { mayamalavagowla: {
	id: "mayamalavagowla",
	name: "Mayamalavagowla",
	melakarta: 15,
	scale: [
		"S",
		"R1",
		"G3",
		"M1",
		"P",
		"D1",
		"N3"
	],
	note: "Melakarta 15: S R1 G3 M1 P D1 N3 S, the same going down."
} };
const ragaPick = (raga, letter) => raga.scale.find((s) => s[0] === letter);
const TALAS = { adi: {
	id: "adi",
	name: "Adi",
	aksharas: 8,
	angas: [
		4,
		2,
		2
	],
	angaNames: [
		"laghu",
		"drutam",
		"drutam"
	]
} };
const TYPES$1 = {
	piece: "music.piece",
	grid: "music.grid",
	staff: "music.staff",
	raw: "music.raw"
};
const NAMES = {
	piece: [
		"the piece",
		"the passage",
		"the notation",
		"the composition"
	],
	grid: [
		"the swara grid",
		"the grid",
		"swara grid"
	],
	staff: [
		"the staff",
		"the western staff",
		"the stave",
		"staff"
	],
	raw: ["the unread text"]
};
const clone$1 = (x) => JSON.parse(JSON.stringify(x));
const same$1 = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const pitchOf = (e) => SEMITONE[e.sw] + 12 * e.oct;
const swaraLabel = (e) => `${e.sw}${e.oct === 1 ? "'" : e.oct === -1 ? "." : ""}`;
const spokenSwara = (e) => `${e.oct === 1 ? "upper " : e.oct === -1 ? "lower " : ""}${LONG_NAME[e.sw]}`;
const longName = (sw) => LONG_NAME[sw];
function westernOf(e) {
	const semis = SEMITONE[e.sw];
	const sp = SPELL[semis];
	const octave = 4 + e.oct;
	return {
		...sp,
		octave,
		midi: 60 + semis + 12 * e.oct,
		label: `${sp.letter}${ACC_SYMBOL[sp.acc]}${octave}`,
		ascii: `${sp.letter}${sp.acc}${octave}`
	};
}
const westernName = (sw) => {
	const sp = SPELL[SEMITONE[sw]];
	return `${sp.letter}${ACC_SYMBOL[sp.acc]}`;
};
const ragaOf = (p) => RAGAS[p.raga];
const talaOf = (p) => TALAS[p.tala];
const startsOf = (events) => {
	let at = ZERO$1;
	return events.map((e) => {
		const s = at;
		at = ratAdd(at, e.dur);
		return s;
	});
};
const totalOf = (events) => events.reduce((t, e) => ratAdd(t, e.dur), ZERO$1);
const pieceNode = (store) => store.all().find((n) => n.type === TYPES$1.piece);
const FILLER$1 = /* @__PURE__ */ new Set([
	"then",
	"and",
	"next",
	"first",
	"speed",
	"kalam",
	"line",
	"the",
	"notes",
	"swaras"
]);
const ASC = /* @__PURE__ */ new Set([
	"ascending",
	"arohanam",
	"arohana"
]);
const DESC = /* @__PURE__ */ new Set([
	"descending",
	"avarohanam",
	"avarohana"
]);
const SWARA_TOKEN = /^(sa|ri|ga|ma|pa|da|ni|s|r|g|m|p|d|n)([123])?(['^\u0307])?$/;
function parseDictation(text, ragaCtx) {
	let s = text.normalize("NFD").toLowerCase().replace(/[’`]/g, "'");
	const out = { toks: [] };
	const title = s.match(/sarali\s+varisai(?:\s+(?:number\s+)?(1|one))?/);
	if (title) {
		out.title = `Sarali varisai ${title[1] ? 1 : ""}`.trim();
		s = s.replace(title[0], " | ");
	}
	const ragaWord = s.match(/\b(?:in\s+)?(?:raga\s+)?(mayamala?vag(?:ow|au)lai?)\b/);
	if (ragaWord) {
		out.raga = "mayamalavagowla";
		s = s.replace(ragaWord[0], " | ");
	} else {
		const other = s.match(/\braga\s+([a-z]+)/);
		if (other) return `The raga "${other[1]}" is not in the rule table yet (only Mayamalavagowla)`;
	}
	const tala = s.match(/\b(?:in\s+)?([a-z]+)\s+tal(?:a|am)\b/);
	if (tala) {
		if (/^a?adi$/.test(tala[1])) out.tala = "adi";
		else return `The tala "${tala[1]}" is not in the rule table yet (only Adi tala)`;
		s = s.replace(tala[0], " | ");
	}
	s = s.replace(/[,\s]*\|[,\s]*/g, " | ");
	const raga = RAGAS[out.raga ?? ragaCtx ?? ""];
	if (!raga) return "Name the raga first, for example \"Mayamalavagowla, Adi tala\"";
	const words = s.replace(/[.:;!?()]/g, " ").split(/\s+/).filter(Boolean);
	for (let i = 0; i < words.length; i++) {
		const raw = words[i];
		if (raw === "," || raw === "-" || raw === "–") {
			if (!out.toks.length) return "A hold mark came before any swara";
			out.toks.push("ext");
			continue;
		}
		const w = raw.replace(/^[,|]+|[,|]+$/g, "");
		if (!w || FILLER$1.has(w)) continue;
		if (ASC.has(w) || DESC.has(w)) {
			const up = [...raga.scale.map((sw) => ({
				sw,
				oct: 0
			})), {
				sw: "S",
				oct: 1
			}];
			out.toks.push(...ASC.has(w) ? up : [...up].reverse());
			continue;
		}
		const m = w.match(SWARA_TOKEN);
		if (!m) return `I could not read "${w}" as a swara`;
		let digit = m[2];
		if (!digit && /^[123]$/.test(words[i + 1] ?? "") && "rgmdn".includes(m[1][0])) digit = words[++i];
		const sw = digit ? SWARA_OK(m[1][0], digit) : "sp".includes(m[1][0]) ? m[1][0].toUpperCase() : ragaPick(raga, m[1][0].toUpperCase());
		if (!sw) return `"${w}${digit && !m[2] ? ` ${digit}` : ""}" is not a swara`;
		out.toks.push({
			sw,
			mark: m[3] ? "upper" : void 0
		});
	}
	if (!out.toks.some((t) => t !== "ext")) return "No swaras were found";
	return out;
}
function placeOctave(sw, prev) {
	if (prev === void 0) return 0;
	let best = 0;
	for (const o of [
		0,
		1,
		-1
	]) if (Math.abs(SEMITONE[sw] + 12 * o - prev) < Math.abs(SEMITONE[sw] + 12 * best - prev)) best = o;
	return best;
}
const emptyPiece = (raga, tala, title) => ({
	kind: "piece",
	title,
	raga,
	tala,
	events: [],
	keep: []
});
function addDictation$1(piece, text) {
	const p = parseDictation(text, piece?.raga);
	if (typeof p === "string") return p;
	if (piece) {
		if (p.raga && p.raga !== piece.raga || p.tala && p.tala !== piece.tala) return "The raga or tala is already set for this piece. Start a new document to change it";
	} else if (!p.tala) return "Name the tala first, for example \"Mayamalavagowla, Adi tala\"";
	const next = piece ? clone$1(piece) : emptyPiece(p.raga, p.tala, p.title ?? `${RAGAS[p.raga].name}, ${TALAS[p.tala].name} tala`);
	for (const t of p.toks) {
		const last = next.events[next.events.length - 1];
		if (t === "ext") {
			last.dur = ratAdd(last.dur, ONE);
			continue;
		}
		const oct = t.oct !== void 0 ? t.oct : t.mark === "upper" ? 1 : placeOctave(t.sw, last ? pitchOf(last) : void 0);
		next.events.push({
			id: `e${next.events.length + 1}`,
			sw: t.sw,
			oct,
			dur: ONE
		});
	}
	next.focus = void 0;
	return next;
}
const ORDINALS = {
	first: 1,
	second: 2,
	third: 3,
	fourth: 4,
	fifth: 5,
	sixth: 6,
	seventh: 7,
	eighth: 8,
	ninth: 9,
	tenth: 10,
	eleventh: 11,
	twelfth: 12,
	thirteenth: 13,
	fourteenth: 14,
	fifteenth: 15,
	sixteenth: 16
};
const NUMBER_WORDS = {
	one: 1,
	two: 2,
	three: 3,
	four: 4,
	five: 5,
	six: 6,
	seven: 7,
	eight: 8,
	nine: 9,
	ten: 10
};
function indexOfRef(w, n) {
	const x = (w ?? "").toLowerCase();
	if (x === "last") return n;
	return ORDINALS[x] ?? NUMBER_WORDS[x] ?? (/^\d+(st|nd|rd|th)?$/.test(x) ? parseInt(x, 10) : void 0);
}
function swaraValue(s, raga) {
	const t = s.trim().toLowerCase().replace(/^(?:the\s+)?(?:swara\s+)?/, "");
	if (/^prati\s+madhyamam?$/.test(t)) return "M2";
	if (/^(?:shuddha\s+)?madhyamam?$/.test(t)) return "M1";
	const m = t.match(/^(sa|ri|ga|ma|pa|da|ni|s|r|g|m|p|d|n)\s*([123])?$/);
	if (!m) return void 0;
	if (m[2]) return SWARA_OK(m[1][0], m[2]);
	return "sp".includes(m[1][0]) ? m[1][0].toUpperCase() : ragaPick(raga, m[1][0].toUpperCase());
}
function westernValue(s) {
	const m = s.trim().toLowerCase().replace(/^(?:the\s+)?(?:note\s+)?/, "").match(/^([a-g])\s*(sharp|flat|natural|#|♯|♭|b)?$/);
	if (!m) return void 0;
	return ({
		c: 0,
		d: 2,
		e: 4,
		f: 5,
		g: 7,
		a: 9,
		b: 11
	}[m[1]] + (!m[2] || m[2] === "natural" ? 0 : m[2] === "sharp" || m[2] === "#" || m[2] === "♯" ? 1 : -1) + 12) % 12;
}
function applyMusicCommand(t, piece) {
	const edit = t.match(/^(?:change|set|make|turn|put)\s+(?:the\s+)?(?:(\w+)\s+(swara|note)|(swara|note)\s+(\w+))\s+(?:to\s+|into\s+|as\s+)?(.+)$/i);
	const keep = t.match(/^keep\s+(?:(it|that)|(?:the\s+)?(\w+)\s+(?:swara|note)|(?:swara|note)\s+(\w+))\s+(?:as\s+)?(?:an?\s+)?anya(?:\s+swara)?$/i);
	if (!edit && !keep) return void 0;
	if (!piece) return { refuse: "Dictate the piece first." };
	const n = piece.events.length;
	if (keep) {
		let idx = piece.focus ? piece.events.findIndex((e) => e.id === piece.focus) + 1 : 0;
		if (!keep[1]) idx = indexOfRef(keep[2] ?? keep[3], n) ?? 0;
		if (!idx) return {
			refuse: keep[1] ? `Which swara do you mean, 1 to ${n}? Say, for example, "keep the fourth swara as anya".` : "There is no such swara.",
			code: "ambiguous_reference"
		};
		if (idx > n) return { refuse: `There are only ${n} swaras.` };
		const e = piece.events[idx - 1];
		if (ragaOf(piece).scale.includes(e.sw)) return { refuse: `Swara ${idx} is ${e.sw}, which is in ${ragaOf(piece).name}. Nothing to keep.` };
		if (piece.keep.includes(e.id)) return { refuse: `Swara ${idx} is already kept as an anya swara.` };
		const next = clone$1(piece);
		next.keep.push(e.id);
		next.focus = e.id;
		return {
			kind: "keep",
			piece: next,
			index: idx
		};
	}
	const m = edit;
	const noun = (m[2] ?? m[3]).toLowerCase();
	const idx = indexOfRef(m[1] ?? m[4], n);
	if (!idx) return {
		refuse: `I could not tell which ${noun} you mean. Say, for example, "the fourth ${noun}".`,
		code: "ambiguous_reference"
	};
	if (idx > n || idx < 1) return { refuse: `There are only ${n} swaras.` };
	const value = m[5].replace(/[.?!]+$/, "");
	const asSwara = swaraValue(value, ragaOf(piece));
	const pc = westernValue(value);
	const useSwara = noun === "swara" ? asSwara : void 0;
	const to = useSwara ?? (pc !== void 0 ? CANON[pc] : asSwara);
	const via = useSwara || pc === void 0 && asSwara ? "swara" : "pitch";
	if (!to) return { refuse: `I could not read "${value}" as a swara or a note name.` };
	const e = piece.events[idx - 1];
	if (e.sw === to) return { refuse: `Swara ${idx} is already ${to}.` };
	const next = clone$1(piece);
	next.events[idx - 1].sw = to;
	next.keep = next.keep.filter((k) => k !== e.id);
	next.focus = e.id;
	return {
		kind: "swara",
		piece: next,
		index: idx,
		from: e.sw,
		to,
		via,
		heard: value,
		alias: via === "pitch" ? ALIASES[SEMITONE[to]] : void 0
	};
}
const cellOf = () => ({
	labels: [],
	ids: [],
	cont: false,
	empty: false
});
function deriveGrid(piece) {
	const tala = talaOf(piece);
	const total = totalOf(piece.events);
	const starts = startsOf(piece.events);
	const per = tala.aksharas;
	const count = Math.max(1, Math.ceil(ratNum(total) / per));
	return {
		kind: "grid",
		tala,
		total,
		avartanas: Array.from({ length: count }, (_, a) => ({
			n: a + 1,
			cells: Array.from({ length: per }, (_, j) => {
				const at = a * per + j;
				const c = cellOf();
				piece.events.forEach((e, i) => {
					const s = ratNum(starts[i]);
					const end = ratNum(ratAdd(starts[i], e.dur));
					if (s >= at && s < at + 1) {
						c.labels.push(swaraLabel(e));
						c.ids.push(e.id);
					} else if (s < at && end > at) c.cont = true;
				});
				if (c.labels.length) c.cont = false;
				c.empty = !c.labels.length && !c.cont;
				return c;
			})
		}))
	};
}
const BAR$1 = 4;
function deriveStaff(piece) {
	const starts = startsOf(piece.events);
	const notes = piece.events.map((e, i) => {
		const w = westernOf(e);
		const barIdx = Math.floor(ratNum(starts[i]) / BAR$1);
		const at = ratSub(starts[i], rat(barIdx * BAR$1));
		return {
			id: e.id,
			sw: e.sw,
			label: w.label,
			ascii: w.ascii,
			letter: w.letter,
			acc: w.acc,
			octave: w.octave,
			midi: w.midi,
			dur: e.dur,
			bar: barIdx + 1,
			at,
			tiedOver: ratCmp(ratAdd(at, e.dur), rat(BAR$1)) > 0
		};
	});
	return {
		kind: "staff",
		clef: "treble",
		time: [4, 4],
		tonic: "C",
		bars: Math.max(1, Math.ceil(ratNum(totalOf(piece.events)) / BAR$1)),
		notes
	};
}
function durName(d) {
	const k = ratStr(d);
	return {
		"4": "whole note",
		"3": "dotted half note",
		"2": "half note",
		"1": "quarter note",
		"1/2": "eighth note",
		"1/4": "sixteenth note",
		"1 1/2": "dotted quarter note"
	}[k] ?? `${k}-quarter note`;
}
function describeStaff(p, level = "brief") {
	const head = `Western staff, treble clef, no key signature, ${p.time[0]}/${p.time[1]} time, with Sa as C. One quarter note is one akshara.`;
	const lead = `${p.notes.length} note${p.notes.length === 1 ? "" : "s"} in ${p.bars} bar${p.bars === 1 ? "" : "s"}.`;
	if (level === "structural") return `${head} ${lead}`;
	return `${head} ${lead} ${Array.from({ length: p.bars }, (_, b) => {
		const body = p.notes.filter((n) => n.bar === b + 1).map((n) => `${n.label.replace("♯", " sharp").replace("♭", " flat")} (${n.sw})${level === "detailed" || ratCmp(n.dur, ONE) !== 0 ? `, ${durName(n.dur)}${n.tiedOver ? ", tied over the bar line" : ""}` : ""}`).join("; ");
		return `Bar ${b + 1}: ${body || "empty"}.`;
	}).join(" ")}`;
}
function describeGrid(p, level = "brief") {
	const t = p.tala;
	const head = `${t.name} tala: ${t.aksharas} aksharas, divided ${t.angas.join(" plus ")}.`;
	const lead = `${p.avartanas.length} avartana${p.avartanas.length === 1 ? "" : "s"}.`;
	if (level === "structural") return `${head} ${lead}`;
	return `${head} ${lead} ${p.avartanas.map((a) => {
		let at = 0;
		const parts = t.angas.map((len, i) => {
			const cells = a.cells.slice(at, at + len);
			at += len;
			const words = cells.map((c) => c.labels.length ? c.labels.join(" ") : c.cont ? "hold" : "empty");
			return `${t.angaNames[i]} ${words.join(", ")}`;
		});
		return `Avartana ${a.n}: ${parts.join("; ")}.`;
	}).join(" ")}`;
}
const rank$1 = [
	"invalid",
	"conflict",
	"unchecked",
	"consistent",
	"verified"
];
const worst$1 = (checks) => checks.reduce((w, c) => rank$1.indexOf(c.verdict) < rank$1.indexOf(w) ? c.verdict : w, "verified");
const NOTATION_ONLY$1 = (mode, what) => ({
	checker: "notation.wellformed@1",
	verdict: "unchecked",
	detail: `${what} Content checks are off in ${mode} mode.`
});
function meterCheck(piece, gridId) {
	const tala = talaOf(piece);
	const per = rat(tala.aksharas);
	const total = totalOf(piece.events);
	const checker = "music.meter-rational-sum@1";
	if (!piece.events.length) return {
		checker,
		verdict: "unchecked",
		detail: "There are no swaras to measure."
	};
	const starts = startsOf(piece.events);
	const count = Math.ceil(ratNum(total) / tala.aksharas);
	const sums = Array.from({ length: count }, (_, a) => {
		const lo = rat(a * tala.aksharas);
		const hi = rat((a + 1) * tala.aksharas);
		return piece.events.reduce((acc, e, i) => {
			const s = ratMax(starts[i], lo);
			const f = ratMin(ratAdd(starts[i], e.dur), hi);
			return ratCmp(f, s) > 0 ? ratAdd(acc, ratSub(f, s)) : acc;
		}, ZERO$1);
	});
	const bad = sums.findIndex((x) => ratCmp(x, per) !== 0);
	const shape = tala.angas.join(" + ");
	if (bad < 0) return {
		checker,
		verdict: "verified",
		detail: `Meter checked with exact rational sums: ${count} avartana${count === 1 ? "" : "s"}, each ${tala.aksharas} aksharas (${shape}).`
	};
	const missing = ratSub(per, sums[bad]);
	return {
		checker,
		verdict: "conflict",
		detail: `Avartana ${bad + 1} has ${ratStr(sums[bad])} of ${tala.aksharas} aksharas in ${tala.name} tala (${shape}); it is ${ratStr(missing)} short.`,
		where: [`${gridId}/avartana${bad + 1}`, `${gridId}/tala`],
		question: `Which do you mean: add the missing ${ratStr(missing)} akshara${ratCmp(missing, ONE) === 0 ? "" : "s"}, or is this passage meant to end early? Nothing was changed.`
	};
}
function ragaCheck(piece, pieceId) {
	const raga = ragaOf(piece);
	const checker = "music.raga-membership@1";
	const anya = piece.events.map((e, i) => ({
		e,
		i
	})).filter(({ e }) => !raga.scale.includes(e.sw));
	const open = anya.filter(({ e }) => !piece.keep.includes(e.id));
	const scope = "This is membership against the scale only. Phrases and gamakas are not checked, so it is Consistent, not Verified.";
	if (open.length) {
		const { e, i } = open[0];
		const here = raga.scale.find((s) => s[0] === e.sw[0]);
		const more = open.length > 1 ? ` (${open.length} anya swaras in all)` : "";
		return {
			checker,
			verdict: "conflict",
			detail: `Anya swara warning: swara ${i + 1} is ${e.sw} (${longName(e.sw)}, ${westernOf(e).label}), which is not in ${raga.name}${more}. ${raga.name} has ${here ?? "no such swara"}${here ? ` (${westernName(here)})` : ""} there.`,
			where: [`${pieceId}/${e.id}`, `${pieceId}/raga`],
			question: `Keep it as an anya swara${here ? `, or did you mean ${here}` : ""}? Nothing was changed.`
		};
	}
	const kept = anya.length ? ` ${anya.length} anya swara${anya.length === 1 ? " is" : "s are"} kept on your say-so (${anya.map(({ i }) => `swara ${i + 1}`).join(", ")}).` : "";
	return {
		checker,
		verdict: "consistent",
		detail: `Every swara used is in ${raga.name} (${raga.scale.join(" ")}).${kept} ${scope}`
	};
}
function staffCheck(staff, piece) {
	const checker = "music.staff-matches-events@1";
	const again = deriveStaff(piece);
	const sum = (s) => s.notes.reduce((t, n) => ratAdd(t, n.dur), ZERO$1);
	if (same$1(again, staff) && ratCmp(sum(staff), totalOf(piece.events)) === 0) return {
		checker,
		verdict: "verified",
		detail: `The staff matches the events: ${staff.notes.length} pitches from the swara-to-pitch table with Sa = C, and the durations add up to ${ratStr(sum(staff))} quarter notes. This checks the drawing against the events, not the music.`
	};
	return {
		checker,
		verdict: "conflict",
		detail: "The staff no longer matches the events it is derived from.",
		question: "Re-derive the staff from the swaras?"
	};
}
function validateMusic(node, store) {
	const mode = store.mode;
	const content = can(mode, "consistency_feedback");
	const piece = pieceNode(store)?.payload;
	let checks = [];
	switch (node.type) {
		case TYPES$1.raw:
			checks = [{
				checker: "parser@1",
				verdict: "unchecked",
				detail: `Kept exactly as typed: ${node.payload.reason}. It is in the review queue.`
			}];
			break;
		case TYPES$1.piece: {
			const p = node.payload;
			checks = content ? [ragaCheck(p, node.id)] : [NOTATION_ONLY$1(mode, `${p.events.length} swaras kept as said.`)];
			break;
		}
		case TYPES$1.grid:
			checks = content && piece ? [meterCheck(piece, node.id)] : [NOTATION_ONLY$1(mode, "The grid is laid out from the swaras you said.")];
			break;
		case TYPES$1.staff: checks = content && piece ? [staffCheck(node.payload, piece)] : [NOTATION_ONLY$1(mode, "The staff is drawn from the swaras you said, with Sa = C.")];
	}
	return {
		status: checks.length ? worst$1(checks) : "unchecked",
		checks
	};
}
const PLAYBACK_LABEL = "plain tones, without gamakas";
const refOf = (e) => ({
	id: e.seq,
	span: [0, e.text.length]
});
const TRANSFORM = "T1";
function docOf$1(store) {
	const all = store.all();
	const piece = all.find((n) => n.type === TYPES$1.piece);
	const grid = all.find((n) => n.type === TYPES$1.grid);
	const staff = all.find((n) => n.type === TYPES$1.staff);
	return piece && grid && staff ? {
		piece,
		grid,
		staff
	} : void 0;
}
function planInsert(store, piece, ref) {
	const ids = {
		piece: newId("n"),
		grid: newId("n"),
		staff: newId("n")
	};
	const mk = (key, payload) => makeNode({
		id: ids[key],
		type: TYPES$1[key],
		role: key === "piece" ? "claims" : `projection.${key}`,
		payload,
		spoken_names: [...NAMES[key]],
		derived_from: key === "piece" ? [] : [ids.piece],
		source: {
			utterances: [ref],
			transform: TRANSFORM
		}
	}, store);
	return [
		mk("piece", piece),
		mk("grid", deriveGrid(piece)),
		mk("staff", deriveStaff(piece))
	].map((node, i) => ({
		kind: "insert",
		target: node.id,
		node,
		transform: TRANSFORM,
		actor: i === 0 ? "student" : "system",
		label: i === 0 ? "dictate the piece" : `derive ${NAMES[i === 1 ? "grid" : "staff"][0]}`
	}));
}
function planUpdate(doc, next, ref, label, transform = TRANSFORM) {
	const src = {
		utterances: [...doc.piece.source.utterances, ref],
		transform: TRANSFORM
	};
	const specs = [{
		kind: "replace_subtree",
		target: doc.piece.id,
		after: next,
		transform,
		actor: "student",
		label
	}, {
		kind: "set_attr",
		target: doc.piece.id,
		attr: "source",
		after: src,
		transform,
		actor: "student",
		label: "record words as source"
	}];
	const rederived = [];
	for (const [n, payload, name] of [[
		doc.grid,
		deriveGrid(next),
		"swara grid"
	], [
		doc.staff,
		deriveStaff(next),
		"staff"
	]]) {
		if (!same$1(n.payload, payload)) {
			specs.push({
				kind: "replace_subtree",
				target: n.id,
				after: payload,
				transform: TRANSFORM,
				actor: "system",
				label: `re-derive the ${name}`
			});
			rederived.push(n.id);
		}
		specs.push({
			kind: "set_attr",
			target: n.id,
			attr: "source",
			after: src,
			transform: TRANSFORM,
			actor: "system",
			label: `sources of the ${name}`
		});
	}
	return {
		specs,
		changed: [doc.piece.id],
		rederived
	};
}
function compileMusic(text, entry, store) {
	const doc = docOf$1(store);
	const r = addDictation$1(doc?.piece.payload, text);
	if (typeof r === "string") {
		const node = makeNode({
			type: TYPES$1.raw,
			role: "raw",
			payload: {
				kind: "raw",
				text,
				reason: r
			},
			spoken_names: [...NAMES.raw],
			source: {
				utterances: [refOf(entry)],
				transform: "T0"
			},
			amber: true,
			confidence: { parse: 0 }
		}, store);
		return [{
			kind: "insert",
			target: node.id,
			node,
			transform: "T0",
			actor: "student",
			label: "keep unread words"
		}];
	}
	return doc ? planUpdate(doc, r, refOf(entry), "add swaras").specs : planInsert(store, r, refOf(entry));
}
function replay(refs, ctx) {
	let piece;
	let last = 0;
	for (const ref of refs) {
		const e = ctx.entry(ref.id);
		if (!e || ref.id <= last || ref.span[0] !== 0 || ref.span[1] !== e.text.length) return "its sources are not cited whole and in order";
		last = ref.id;
		if (e.kind === "dictation") {
			const r = addDictation$1(piece, e.text);
			if (typeof r === "string") return `Layer A #${e.seq} does not compile (${r})`;
			piece = r;
		} else if (e.kind === "command") {
			const r = applyMusicCommand(normaliseCommand(entryBody(e)), piece);
			if (!r || "refuse" in r) return `Layer A #${e.seq} is not a music edit that applies here`;
			piece = r.piece;
		} else return `Layer A #${e.seq} is neither dictation nor a command`;
	}
	return piece ?? "it cites no words";
}
const groundPiece = (node, ctx) => {
	const p = replay(node.source.utterances, ctx);
	if (typeof p === "string") return p;
	return {
		payload: p,
		spoken_names: NAMES.piece,
		role: "claims"
	};
};
const groundDerived = (key) => (node, ctx) => {
	const piece = ctx.nodes().find((n) => n.type === TYPES$1.piece);
	if (!piece) return "the piece it is drawn from is missing";
	if (canonical(node.derived_from) !== canonical([piece.id])) return "its derived_from edge is not the piece";
	if (canonical(node.source.utterances) !== canonical(piece.source.utterances)) return "its sources are not the sources of the piece";
	const p = replay(piece.source.utterances, ctx);
	if (typeof p === "string") return p;
	return {
		payload: key === "grid" ? deriveGrid(p) : deriveStaff(p),
		spoken_names: NAMES[key],
		role: `projection.${key}`
	};
};
const groundRaw = (node, ctx) => {
	const p = node.payload;
	const e = ctx.entry(node.source.utterances[0]?.id ?? -1);
	if (!e || e.kind !== "dictation" || e.text !== p.text) return "its text is not the words it cites";
	if (![void 0, ctx.nodes().find((n) => n.type === TYPES$1.piece)?.payload].map((c) => addDictation$1(c, e.text)).find((r) => typeof r === "string" && r === p.reason)) return "those words do compile, so they would not be kept raw";
	return {
		payload: p,
		spoken_names: NAMES.raw,
		role: "raw",
		amber: true,
		confidence: { parse: 0 }
	};
};
const MUSIC_GROUNDING = {
	[TYPES$1.piece]: groundPiece,
	[TYPES$1.grid]: groundDerived("grid"),
	[TYPES$1.staff]: groundDerived("staff"),
	[TYPES$1.raw]: groundRaw
};

// web/src/demos/musicExport.ts
const VALUES = [
	{
		d: rat(4),
		type: "whole",
		dots: 0
	},
	{
		d: rat(3),
		type: "half",
		dots: 1
	},
	{
		d: rat(2),
		type: "half",
		dots: 0
	},
	{
		d: rat(3, 2),
		type: "quarter",
		dots: 1
	},
	{
		d: rat(1),
		type: "quarter",
		dots: 0
	},
	{
		d: rat(3, 4),
		type: "eighth",
		dots: 1
	},
	{
		d: rat(1, 2),
		type: "eighth",
		dots: 0
	},
	{
		d: rat(1, 4),
		type: "16th",
		dots: 0
	}
];
const ZERO = rat(0);
const BAR = rat(4);
function engrave(events) {
	const bars = [[]];
	let room = BAR;
	for (const ev of events) {
		let left = ev.dur;
		const mine = [];
		while (ratCmp(left, ZERO) > 0) {
			if (ratCmp(room, ZERO) === 0) {
				bars.push([]);
				room = BAR;
			}
			let chunk = ratCmp(left, room) < 0 ? left : room;
			left = ratSub(left, chunk);
			room = ratSub(room, chunk);
			while (ratCmp(chunk, ZERO) > 0) {
				const v = VALUES.find((x) => ratCmp(x.d, chunk) <= 0);
				if (!v) throw new Error(`A duration of ${ratStr(chunk)} quarter notes cannot be written as a note value.`);
				const p = {
					ev,
					dur: v.d,
					type: v.type,
					dots: v.dots,
					tie: void 0
				};
				bars[bars.length - 1].push(p);
				mine.push(p);
				chunk = ratSub(chunk, v.d);
			}
		}
		mine.forEach((p, i) => {
			p.tie = mine.length === 1 ? void 0 : i === 0 ? "start" : i === mine.length - 1 ? "stop" : "both";
		});
	}
	return bars.filter((b) => b.length);
}
function exportSummary(piece) {
	return {
		notes: piece.events.length,
		bars: engrave(piece.events).length,
		quarters: ratStr(totalOf(piece.events))
	};
}

// web/src/demos/musicModule.ts
const cap$1 = (s) => s.charAt(0).toUpperCase() + s.slice(1);
function describePiece(p, level) {
	const raga = RAGAS[p.raga].name;
	const tala = TALAS[p.tala];
	const avartanas = Math.max(1, Math.ceil(ratNum(totalOf(p.events)) / tala.aksharas));
	const head = `${p.title}, ${raga}, ${tala.name} tala, ${p.events.length} swara${p.events.length === 1 ? "" : "s"} in ${avartanas} avartana${avartanas === 1 ? "" : "s"}.`;
	if (level === "structural") return `The piece: ${head}`;
	return `The piece: ${head} ${p.events.map((e) => `${spokenSwara(e)}${level === "detailed" && e.dur[0] !== e.dur[1] ? ` held ${ratStr(e.dur)} aksharas` : ""}`).join(", ")}.`;
}
function describeMusic(node, level, _store) {
	switch (node.type) {
		case TYPES$1.piece: return describePiece(node.payload, level);
		case TYPES$1.grid: return `The swara grid. ${describeGrid(node.payload, level)}`;
		case TYPES$1.staff: return `The staff. ${describeStaff(node.payload, level)}`;
		case TYPES$1.raw: {
			const p = node.payload;
			return `The unread text: kept exactly as typed, "${p.text}". ${p.reason}.`;
		}
	}
	return node.type;
}
const lastEntry$1 = (store) => {
	const all = store.ledger.all();
	return all[all.length - 1];
};
const noDoc = () => ({
	ok: false,
	say: "Dictate the piece first.",
	politeness: "polite",
	kind: "error"
});
const nameOf = (store, id) => store.get(id)?.spoken_names[0] ?? id;
function ragaSpeech(store, id) {
	const c = store.get(id)?.validation.checks.find((x) => x.checker.startsWith("music.raga") && x.verdict === "conflict");
	return c ? {
		say: `${c.detail} ${c.question ?? ""}`.trim(),
		question: true
	} : void 0;
}
function editSpeech(edit, store, practice, mode, change, doc) {
	const id = doc.piece.id;
	const refreshed = change.refreshed.length ? `Re-derived: ${listWords(change.refreshed.map((x) => nameOf(store, x)))}.` : "";
	if (edit.kind === "keep") {
		const e = edit.piece.events[edit.index - 1];
		return {
			ok: true,
			say: `Swara ${edit.index} (${e.sw}) is kept as an anya swara, as you said. The raga check now reads ${VERDICT_WORD[store.get(id).validation.status]}: that is your decision, not a finding that ${e.sw} belongs to ${RAGAS[edit.piece.raga].name}.`,
			politeness: "polite",
			kind: "command",
			change
		};
	}
	const ev = edit.piece.events[edit.index - 1];
	const was = `${edit.from} (${longName(edit.from)}, ${westernOf({
		sw: edit.from,
		oct: ev.oct
	}).label})`;
	const now = `${edit.to} (${longName(edit.to)}, ${westernOf(ev).label})`;
	let say = `Swara ${edit.index} was ${was} and is now ${now}.`;
	if (edit.via === "pitch") say += ` "${edit.heard}" is ${edit.to} with Sa as C.${edit.alias ? ` The same pitch is also written ${edit.alias}.` : ""}`;
	say += ` The swara grid and the staff both follow this one event. ${refreshed}`;
	if (!practice) return {
		ok: true,
		say: `${say} Notation checks only in ${mode} mode: no feedback.`,
		politeness: "polite",
		kind: "command",
		change
	};
	const warn = ragaSpeech(store, id);
	if (warn) return {
		ok: true,
		say: `${say} ${warn.say}`,
		politeness: "assertive",
		kind: "question",
		change
	};
	const meter = store.get(doc.grid.id).validation.checks[0];
	return {
		ok: true,
		say: `${say} Raga membership: ${VERDICT_WORD[store.get(id).validation.status]}. Meter: ${VERDICT_WORD[meter.verdict]}.`,
		politeness: "polite",
		kind: "command",
		change
	};
}
function musicCommand(t, engine) {
	const store = engine.store;
	const doc = docOf$1(store);
	let m;
	if ((m = t.match(/^delete (.+)$/i)) && !/^(everything|all|the whole answer)$/i.test(m[1])) {
		const node = engine.resolve(m[1]);
		if (doc && node && [
			doc.piece.id,
			doc.grid.id,
			doc.staff.id
		].includes(node.id)) return {
			ok: false,
			say: `${cap$1(node.spoken_names[0])} is linked to the rest of the piece, so it is not deleted on its own. Say "delete everything" to remove the piece.`,
			politeness: "polite",
			kind: "error"
		};
	}
	if (/^keep\b.*\banya\b/i.test(t)) requireCap(engine.mode, "consistency_feedback", "Answering the raga check");
	const edit = applyMusicCommand(t, doc?.piece.payload);
	if (edit) {
		if ("refuse" in edit) return {
			ok: false,
			say: edit.refuse,
			politeness: "polite",
			kind: "error",
			code: edit.code
		};
		const entry = lastEntry$1(store);
		const label = edit.kind === "keep" ? `keep swara ${edit.index} as anya` : `swara ${edit.index} to ${edit.to}`;
		const plan = planUpdate(doc, edit.piece, {
			id: entry.seq,
			span: [0, entry.text.length]
		}, label, edit.kind === "swara" && edit.via === "pitch" ? "T1" : "T0");
		const change = store.apply(plan.specs, label);
		return editSpeech(edit, store, can(engine.mode, "consistency_feedback"), engine.mode, {
			...change,
			nodes: plan.changed,
			refreshed: plan.rederived
		}, doc);
	}
	if (m = t.match(/^export(?: (?:it|this|the piece|the passage))?(?: as)? (music ?xml|midi)$/i)) {
		if (!doc) return noDoc();
		const s = exportSummary(doc.piece.payload);
		const xml = /xml/i.test(m[1]);
		return {
			ok: true,
			say: `${xml ? "MusicXML 4.0" : "MIDI"} is ready: ${s.notes} notes${xml ? ` in ${s.bars} bars` : ""}, Sa as C, no gamakas. Use the Export ${xml ? "MusicXML" : "MIDI"} button to download the file.`,
			politeness: "polite",
			kind: "command"
		};
	}
	if (/^(?:play|play (?:the |this )?(?:piece|passage|notation|it|this)|start playback)$/i.test(t)) {
		if (!doc) return noDoc();
		return {
			ok: true,
			say: `Playing ${doc.piece.payload.events.length} notes as ${PLAYBACK_LABEL}. Say stop to stop.`,
			politeness: "polite",
			kind: "command"
		};
	}
	if (/^(?:stop|stop playing|stop playback)$/i.test(t)) return {
		ok: true,
		say: "Stopped.",
		politeness: "polite",
		kind: "command"
	};
}
function musicDiff(before, after) {
	const of = (ns) => ns.find((n) => n.type === TYPES$1.piece);
	const [b, a] = [of(before), of(after)];
	const covers = [b?.id, a?.id].filter(Boolean);
	if (!b || !a) return {
		say: a ? `${cap$1(describePiece(a.payload, "structural"))}` : b ? "The piece is gone." : "",
		covers
	};
	const [p, q] = [b.payload, a.payload];
	const name = (e) => `${e.sw} (${longName(e.sw)}, ${westernOf(e).label})`;
	const out = [];
	q.events.forEach((e, i) => {
		const o = p.events[i];
		if (o && (o.sw !== e.sw || o.oct !== e.oct)) out.push(`Swara ${i + 1} was ${name(o)} and is now ${name(e)}.`);
		if (o && ratStr(o.dur) !== ratStr(e.dur)) out.push(`Swara ${i + 1} was held ${ratStr(o.dur)} and is now held ${ratStr(e.dur)} aksharas.`);
		if (p.keep.includes(e.id) !== q.keep.includes(e.id)) out.push(`Swara ${i + 1} is ${q.keep.includes(e.id) ? "now kept" : "no longer kept"} as an anya swara.`);
	});
	const more = q.events.length - p.events.length;
	if (more > 0) out.push(`${more} swara${more === 1 ? " is" : "s are"} new: ${q.events.slice(p.events.length).map((e) => spokenSwara(e)).join(", ")}.`);
	if (more < 0) out.push(`${-more} swara${more === -1 ? " is" : "s are"} gone: ${p.events.slice(q.events.length).map((e) => spokenSwara(e)).join(", ")}.`);
	if (p.title !== q.title || p.raga !== q.raga || p.tala !== q.tala) out.push(describePiece(q, "structural"));
	return {
		say: out.join(" "),
		covers
	};
}
function musicAfterDictation(change, engine) {
	const store = engine.store;
	const raw = change.nodes.map((id) => store.get(id)).find((n) => n?.type === TYPES$1.raw);
	if (raw) return {
		ok: true,
		say: `I could not read that: ${raw.payload.reason}. Your words are kept exactly as typed (amber) and added to the review queue. Nothing was guessed.`,
		politeness: "polite",
		kind: "dictation",
		change
	};
	const doc = docOf$1(store);
	if (!doc) return void 0;
	const p = doc.piece.payload;
	const tala = TALAS[p.tala];
	const avartanas = doc.grid.payload.avartanas.length;
	const head = `Saved ${p.events.length} swaras in ${RAGAS[p.raga].name}, ${tala.name} tala (${tala.aksharas} aksharas, ${tala.angas.join(" + ")}): the swara grid and the Western staff with Sa as C are linked projections of one set of events.`;
	if (!can(engine.mode, "consistency_feedback")) return {
		ok: true,
		say: `${head} Notation checks only in ${engine.mode} mode: no feedback.`,
		politeness: "polite",
		kind: "dictation",
		change
	};
	const bad = [doc.grid, doc.piece].flatMap((n) => n.validation.checks).find((c) => c.verdict === "conflict");
	if (bad) return {
		ok: true,
		say: `${head} ${bad.detail} ${bad.question ?? ""}`.trim(),
		politeness: "assertive",
		kind: "question",
		change
	};
	const word = (n, prefix) => {
		const c = n.validation.checks.find((x) => x.checker.startsWith(prefix));
		return c ? VERDICT_WORD[c.verdict] : "not run";
	};
	return {
		ok: true,
		say: `${head} ${avartanas} avartana${avartanas === 1 ? "" : "s"}. Checks: meter ${word(doc.grid, "music.meter")}; raga membership ${word(doc.piece, "music.raga")} (membership only, no gamakas); staff ${word(doc.staff, "music.staff")}.`,
		politeness: "polite",
		kind: "dictation",
		change
	};
}
const musicModule = {
	id: "music",
	compile: compileMusic,
	validatorPrefix: ["music."],
	validator: validateMusic,
	describe: describeMusic,
	command: musicCommand,
	grounding: MUSIC_GROUNDING,
	afterDictation: musicAfterDictation,
	diff: musicDiff
};

// web/src/demos/writingTypes.ts
const TYPES = {
	heading: "writing.heading",
	paragraph: "writing.paragraph",
	list: "writing.list",
	proposal: "writing.proposal",
	cutplan: "writing.cutplan"
};
const SIMULATED_LABEL = "Simulated polish (fixed rules, no AI model)";
const NO_FACTS = "SCRIBE does not check historical facts.";
const UNSAFE_NOTE = "This simulator deliberately includes one unsafe rewrite, “many farmers” → “most farmers”, so you can see the meaning lock catch it.";
const clone = (x) => JSON.parse(JSON.stringify(x));
function unitsOf(doc) {
	const out = [];
	let h = 0;
	let sn = 0;
	let pn = 0;
	let item = 0;
	doc.blocks.forEach((b, block) => {
		if (b.kind === "heading") out.push({
			kind: "heading",
			n: ++h,
			block,
			s: b.s
		});
		else if (b.kind === "paragraph") {
			pn += 1;
			for (const s of b.sentences) out.push({
				kind: "sentence",
				n: ++sn,
				para: pn,
				block,
				s
			});
		} else {
			out.push({
				kind: "sentence",
				n: ++sn,
				block,
				s: b.lead,
				lead: true
			});
			for (const s of b.items) out.push({
				kind: "item",
				n: ++item,
				block,
				s
			});
		}
	});
	return out;
}
function namesOf(doc, key) {
	let h = 0;
	let p = 0;
	for (const b of doc.blocks) {
		if (b.kind === "heading") h += 1;
		if (b.kind === "paragraph") p += 1;
		if (b.key === key) return b.kind === "heading" ? [`heading ${h}`] : b.kind === "paragraph" ? [`paragraph ${p}`] : ["the list", "list"];
	}
	return [];
}
const wordTokens = (s) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
function countWords(doc) {
	return unitsOf(doc).reduce((n, u) => n + wordTokens(u.s.text).length, 0);
}
function blockTransform(b) {
	const all = b.kind === "heading" ? [b.s] : b.kind === "paragraph" ? b.sentences : [b.lead, ...b.items];
	const rank = [
		"T0",
		"T1",
		"T2",
		"T3"
	];
	let r = b.kind === "paragraph" ? 0 : 1;
	for (const s of all) r = Math.max(r, rank.indexOf(s.cls));
	return rank[r];
}
const blockAi = (b) => (b.kind === "heading" ? [b.s] : b.kind === "paragraph" ? b.sentences : [b.lead, ...b.items]).some((s) => !!s.ai);
const blockAmber = (b) => (b.kind === "heading" ? [b.s] : b.kind === "paragraph" ? b.sentences : [b.lead, ...b.items]).some((s) => !!s.amber);
const unitKey = (s) => `${s.seq}:${s.span[0]}`;
function changedKeys(before, after) {
	const a = new Map(unitsOf(after).map((u) => [unitKey(u.s), u.s.text]));
	return unitsOf(before).filter((u) => a.get(unitKey(u.s)) !== u.s.text).map((u) => unitKey(u.s)).sort();
}

// web/src/demos/writingParse.ts
const lowOf = (w) => w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
function tokenize(text) {
	const out = [];
	const re = /\S+/g;
	let m;
	while (m = re.exec(text)) out.push({
		raw: m[0],
		low: lowOf(m[0]),
		s: m.index,
		e: m.index + m[0].length
	});
	return out;
}
const ORD = {
	first: 1,
	firstly: 1,
	second: 2,
	secondly: 2,
	third: 3,
	thirdly: 3,
	fourth: 4,
	fourthly: 4,
	fifth: 5,
	sixth: 6,
	seventh: 7,
	eighth: 8,
	ninth: 9,
	tenth: 10
};
const ABBR = /* @__PURE__ */ new Set([
	"e.g",
	"i.e",
	"etc",
	"dr",
	"mr",
	"mrs",
	"ms",
	"st",
	"no",
	"vs",
	"approx",
	"prof",
	"ca",
	"fig",
	"eg",
	"ie",
	"inc",
	"jr",
	"sr"
]);
function endsSentence(t, next) {
	const m = t.raw.match(/^(.*?)([.!?]+)["')\]”’]*$/);
	if (!m) return /:$/.test(t.raw) && !!next && /,$/.test(next.raw) && ORD[next.low] === 1;
	if (m[2] !== ".") return true;
	const core = m[1].toLowerCase();
	if (/^(?:[a-z]\.)+[a-z]?$/i.test(m[1]) || /^[a-z]$/i.test(m[1]) && m[1] === m[1].toUpperCase()) return false;
	if (core === "etc") return !!next && /^[A-Z]/.test(next.raw);
	if (ABBR.has(core)) return false;
	return true;
}
function splitSentences(toks) {
	const out = [];
	let cur = [];
	toks.forEach((t, i) => {
		cur.push(t);
		if (endsSentence(t, toks[i + 1])) {
			out.push(cur);
			cur = [];
		}
	});
	if (cur.length) out.push(cur);
	return out;
}
const join = (toks) => toks.map((t) => t.raw).join(" ");
const PREPS = /* @__PURE__ */ new Set([
	"in",
	"on",
	"at",
	"by",
	"from",
	"since",
	"during",
	"after",
	"before",
	"until",
	"till",
	"through",
	"to",
	"with",
	"of",
	"for",
	"under",
	"over",
	"around",
	"about",
	"across",
	"between",
	"within",
	"near",
	"among",
	"into",
	"towards"
]);
const LEAD = /* @__PURE__ */ new Set([
	"starting",
	"beginning",
	"around",
	"roughly",
	"approximately",
	"about",
	"nearly",
	"almost",
	"only",
	"mostly"
]);
const ANCH = /* @__PURE__ */ new Set([...PREPS, ...LEAD]);
const PROSE_BEFORE = /* @__PURE__ */ new Set([
	"with",
	"had",
	"has",
	"have",
	"was",
	"were",
	"is",
	"are",
	"be",
	"been",
	"there",
	"any",
	"of",
	"for",
	"the",
	"a",
	"an",
	"to",
	"in",
	"on",
	"at",
	"by",
	"from",
	"saw",
	"faced",
	"little",
	"almost",
	"virtually",
	"without",
	"no",
	"long",
	"short",
	"their",
	"its",
	"our",
	"his",
	"her",
	"my",
	"your",
	"and",
	"or",
	"but",
	"that",
	"which",
	"this",
	"these",
	"those",
	"not",
	"there’s",
	"there's",
	"it",
	"they",
	"we",
	"i",
	"you"
]);
const CLAUSE = /* @__PURE__ */ new Set([
	"and",
	"but",
	"or",
	"which",
	"that",
	"who",
	"because",
	"so",
	"then",
	"was",
	"were",
	"is",
	"are",
	"had",
	"has",
	"have",
	"will",
	"would",
	"can",
	"could",
	"should",
	"may",
	"might",
	"not",
	"no",
	"when",
	"while",
	"if"
]);
const NUMW$1 = /* @__PURE__ */ new Set([
	"zero",
	"one",
	"two",
	"three",
	"four",
	"five",
	"six",
	"seven",
	"eight",
	"nine",
	"ten",
	"eleven",
	"twelve",
	"thirteen",
	"fourteen",
	"fifteen",
	"sixteen",
	"seventeen",
	"eighteen",
	"nineteen",
	"twenty",
	"thirty",
	"forty",
	"fifty",
	"sixty",
	"seventy",
	"eighty",
	"ninety",
	"hundred",
	"thousand",
	"lakh",
	"crore",
	"million",
	"billion",
	"half"
]);
const QUAL = /* @__PURE__ */ new Set([
	"about",
	"around",
	"roughly",
	"approximately",
	"nearly",
	"almost",
	"over",
	"under",
	"only",
	"just"
]);
const UNITS = /* @__PURE__ */ new Set([
	"percent",
	"per",
	"cent",
	"tonnes",
	"tonne",
	"tons",
	"ton",
	"million",
	"billion",
	"crore",
	"lakh",
	"hectares",
	"acres",
	"kg",
	"kilograms",
	"farmers",
	"people",
	"years",
	"districts",
	"states",
	"villages",
	"times"
]);
const DEC_WORD = /* @__PURE__ */ new Set([
	"twenties",
	"thirties",
	"forties",
	"fifties",
	"sixties",
	"seventies",
	"eighties",
	"nineties"
]);
const DATE_FILL = /* @__PURE__ */ new Set([
	"the",
	"late",
	"early",
	"mid",
	"middle",
	"century",
	"hundred",
	...[...NUMW$1].filter((w) => w !== "half" && w !== "million" && w !== "billion" && w !== "lakh" && w !== "crore" && w !== "thousand")
]);
const isYearish = (w) => /^(1[0-9]{3}|20[0-9]{2})s?$/.test(w) || /^'?[0-9]0s$/.test(w) || DEC_WORD.has(w) || /^(mid|late|early)-?\d{4}s?$/.test(w);
const isDateish = (w) => isYearish(w) || DATE_FILL.has(w);
const hasYear = (ts) => ts.some((t) => isYearish(t.low) || t.low === "nineteen" || t.low === "eighteen");
const isNum = (w) => /^\d[\d,.]*%?$/.test(w) || NUMW$1.has(w);
function findMarker(toks, from = 0) {
	for (let i = from; i < toks.length; i++) {
		const a = toks[i].low;
		const b = toks[i + 1]?.low;
		if (a === "no" && (b === "wait" || b === "sorry")) return {
			start: i,
			len: 2,
			text: `no ${b}`
		};
		if (a === "scratch" && b === "that") return {
			start: i,
			len: 2,
			text: "scratch that"
		};
		if (a === "correction" && /[,:;]$/.test(toks[i].raw)) return {
			start: i,
			len: 1,
			text: "correction"
		};
		if (a === "i" && b === "mean" && (i > 0 && /[,;:—–-]$/.test(toks[i - 1].raw) || /,$/.test(toks[i + 1].raw))) return {
			start: i,
			len: 2,
			text: "I mean"
		};
	}
}
function resolveStart(pre, r) {
	if (!pre.length || !r.length) return void 0;
	if (PROSE_BEFORE.has(pre[pre.length - 1].low)) return void 0;
	let li = 0;
	while (li < r.length && ANCH.has(r[li].low) && li < 3) li++;
	let ce = li;
	while (ce < r.length && isDateish(r[ce].low)) ce++;
	if (ce > li && hasYear(r.slice(li, ce))) {
		let ts = pre.length;
		while (ts > 0 && isDateish(pre[ts - 1].low)) ts--;
		if (ts === pre.length || !hasYear(pre.slice(ts))) return void 0;
		const lead = r.slice(0, li).map((t) => t.low);
		let lp = ts;
		while (lp > 0 && ANCH.has(pre[lp - 1].low) && ts - lp < 3) lp--;
		const pl = pre.slice(lp, ts).map((t) => t.low);
		if (!lead.length || !pl.length) return ts;
		let m = 0;
		while (m < pl.length && m < lead.length && pl[pl.length - 1 - m] === lead[lead.length - 1 - m]) m++;
		return m > 0 ? ts - m : void 0;
	}
	let lq = 0;
	while (lq < r.length && PREPS.has(r[lq].low) && !QUAL.has(r[lq].low) && lq < 2) lq++;
	const qlead = r.slice(0, lq).map((t) => t.low);
	const rq = r.slice(lq);
	let qi = 0;
	while (qi < rq.length && QUAL.has(rq[qi].low)) qi++;
	let ni = qi;
	while (ni < rq.length && isNum(rq[ni].low)) ni++;
	if (ni > qi) {
		let ui = ni;
		while (ui < rq.length && UNITS.has(rq[ui].low)) ui++;
		if (ui === ni && ni === rq.length - 1 && /^\p{L}+$/u.test(rq[ni].low) && !PROSE_BEFORE.has(rq[ni].low)) ui = ni + 1;
		const quals = rq.slice(0, qi).map((t) => t.low);
		const unit = rq.slice(ni, ui).map((t) => t.low);
		let end = pre.length;
		for (let k = unit.length - 1; k >= 0; k--) {
			if (end === 0 || pre[end - 1].low !== unit[k]) return void 0;
			end--;
		}
		let ns = end;
		while (ns > 0 && isNum(pre[ns - 1].low)) ns--;
		if (ns === end) return void 0;
		let qs = ns;
		while (qs > 0 && QUAL.has(pre[qs - 1].low)) qs--;
		const pq = pre.slice(qs, ns).map((t) => t.low);
		if (canonical(pq) !== canonical(quals)) return void 0;
		if (!qlead.length) return qs;
		const before = qs > 0 ? pre[qs - 1].low : "";
		if (!PREPS.has(before) || QUAL.has(before)) return qs;
		return before === qlead[qlead.length - 1] ? qs - 1 : void 0;
	}
	const a = r[0].low;
	const numeric = (ts) => ts.some((t) => /\d/.test(t.low) || isNum(t.low) || isYearish(t.low));
	if (PREPS.has(a) && r.length <= 5 && !r.some((t) => CLAUSE.has(t.low)) && !numeric(r)) {
		const at = pre.map((t, i) => t.low === a ? i : -1).filter((i) => i >= 0);
		if (at.length === 1) {
			const phrase = pre.slice(at[0]);
			if (phrase.length <= r.length + 1 && phrase.length <= 5 && !phrase.some((t) => CLAUSE.has(t.low)) && !numeric(phrase)) return at[0];
		}
	}
}
const QB = /[“”"«»„‟‹›()\[\]{}「」『』]/;
const hasQuoteOrBracket = (t) => QB.test(t.raw) || /^['‘’‚]/.test(t.raw) || /['‘’‚][.,;:!?]*$/.test(t.raw);
function insideQuote(ts) {
	const n = (re) => ts.reduce((k, t) => k + (t.raw.match(re)?.length ?? 0), 0);
	if (n(/"/g) % 2 === 1) return true;
	if (n(/[“«„]/g) > n(/[”»‟]/g)) return true;
	if (n(/[(\[{「『]/g) > n(/[)\]}」』]/g)) return true;
	return ts.filter((t) => /^['‘‚]/.test(t.raw)).length > ts.filter((t) => /['’][.,;:!?]*$/.test(t.raw)).length;
}
function repair(sent) {
	let toks = sent;
	const struck = [];
	let from = 0;
	let guard = 0;
	for (;;) {
		const mk = findMarker(toks, from);
		if (!mk || guard++ > 8) break;
		const pre = toks.slice(0, mk.start);
		const after = toks.slice(mk.start + mk.len);
		const nxt = findMarker(after, 0);
		const r = nxt ? after.slice(0, nxt.start) : after;
		const rest = nxt ? after.slice(nxt.start) : [];
		const markerToks = toks.slice(mk.start, mk.start + mk.len);
		let j = insideQuote(pre) || markerToks.some(hasQuoteOrBracket) ? void 0 : resolveStart(pre, r);
		if (j !== void 0 && pre.slice(j).some(hasQuoteOrBracket)) j = void 0;
		if (j === void 0) return {
			toks: sent,
			struck: [],
			amber: `A possible self-correction (“${mk.text}”) was not applied: SCRIBE could not tell with certainty which words it replaces, so every word is kept as typed. Decide by editing the sentence.`
		};
		const gone = pre.slice(j);
		const mt = toks.slice(mk.start, mk.start + mk.len);
		struck.push({
			text: join(gone).replace(/[,;:]+$/, ""),
			marker: mk.text,
			span: [gone[0].s, gone[gone.length - 1].e],
			markerSpan: [mt[0].s, mt[mt.length - 1].e]
		});
		const head = pre.slice(0, j);
		let next = [
			...head,
			...r,
			...rest
		];
		if (j === 0 && sent[0] && /^\p{Lu}/u.test(sent[0].raw) && next[0]) next = [{
			...next[0],
			raw: next[0].raw.replace(/^\p{L}/u, (c) => c.toUpperCase())
		}, ...next.slice(1)];
		toks = next;
		from = head.length + r.length;
	}
	return {
		toks,
		struck
	};
}
const maxN = (re, xs) => xs.reduce((m, x) => Math.max(m, parseInt(x.match(re)?.[1] ?? "0", 10)), 0);
function counters(doc) {
	const sids = [];
	for (const b of doc.blocks) if (b.kind === "heading") sids.push(b.s.id);
	else if (b.kind === "paragraph") b.sentences.forEach((s) => sids.push(s.id));
	else sids.push(b.lead.id, ...b.items.map((i) => i.id));
	return {
		s: maxN(/^s(\d+)$/, sids) + 1,
		b: maxN(/^b(\d+)$/, doc.blocks.map((b) => b.key)) + 1
	};
}
const LEADIN = /\b(?:two|three|four|five|six|seven|eight|nine|ten|[2-9]|10)\b|\b(?:following|as follows|includ(?:e|es|ed|ing)|effects?|reasons?|causes?|consequences|results?|impacts?|benefits?|problems?|features?|points?|factors?|changes)\b/i;
const isLeadIn = (text) => LEADIN.test(text);
function enumOf(sent) {
	const t = sent[0];
	const n = t ? ORD[t.low] : void 0;
	if (!t || !n || !/[,:]$/.test(t.raw)) return void 0;
	return {
		n,
		word: t.raw,
		rest: sent.slice(1)
	};
}
function headingOf(sent) {
	const a = sent[0];
	if (!a) return void 0;
	if (/^heading:$/i.test(a.raw)) return {
		lead: "heading:",
		rest: sent.slice(1)
	};
	if (a.low === "new" && sent[1] && /^heading:?$/i.test(sent[1].raw)) return {
		lead: "new heading",
		rest: sent.slice(2)
	};
}
const isNewPara = (sent) => sent[0]?.low === "new" && sent[1]?.low === "paragraph";
function sentenceFrom(id, entryText, seq, r, all, cls) {
	const text = join(r.toks);
	const s = {
		id,
		text,
		original: text,
		cls,
		seq,
		span: [all[0].s, all[all.length - 1].e]
	};
	if (r.struck.length) s.struck = r.struck;
	if (r.amber) s.amber = r.amber;
	return s;
}
function addDictation(base, text, seq) {
	const doc = clone(base);
	const c = counters(doc);
	const rep = {
		corrections: [],
		amber: [],
		added: [],
		headings: 0,
		lists: 0
	};
	const sid = () => `s${c.s++}`;
	const bkey = () => `b${c.b++}`;
	const sents = splitSentences(tokenize(text));
	let forceNew = false;
	const note = (s) => {
		rep.added.push(s.id);
		if (s.amber) rep.amber.push(s.id);
		for (const k of s.struck ?? []) rep.corrections.push({
			sid: s.id,
			said: k.text,
			then: s.text,
			marker: k.marker
		});
	};
	const openPara = () => {
		const last = doc.blocks[doc.blocks.length - 1];
		if (!forceNew && last && last.kind === "paragraph") return last;
		forceNew = false;
		const p = {
			kind: "paragraph",
			key: bkey(),
			sentences: []
		};
		doc.blocks.push(p);
		return p;
	};
	const mkItem = (e) => {
		const r = repair(e.rest);
		if (r.toks[0]) r.toks = [{
			...r.toks[0],
			raw: r.toks[0].raw.replace(/^\p{L}/u, (c) => c.toUpperCase())
		}, ...r.toks.slice(1)];
		return {
			...sentenceFrom(sid(), text, seq, r, e.rest.length ? e.rest : [{
				raw: "",
				low: "",
				s: 0,
				e: 0
			}], "T1"),
			n: e.n,
			enumerator: e.word
		};
	};
	for (let i = 0; i < sents.length; i++) {
		let sent = sents[i];
		if (isNewPara(sent)) {
			forceNew = true;
			sent = sent.slice(2);
			if (!sent.length) continue;
		}
		const h = headingOf(sent);
		if (h) {
			const words = h.rest.map((t, k) => k === h.rest.length - 1 ? {
				...t,
				raw: t.raw.replace(/[.!?]+$/, "")
			} : t);
			const empty = !words.some((t) => /[\p{L}\p{N}]/u.test(t.raw));
			const r = empty ? {
				toks: [],
				struck: [],
				amber: "A heading was announced but no words followed it."
			} : {
				toks: words,
				struck: []
			};
			const s = sentenceFrom(sid(), text, seq, r, empty ? sent : words, "T1");
			const hb = {
				kind: "heading",
				key: bkey(),
				s,
				lead: h.lead
			};
			doc.blocks.push(hb);
			note(s);
			rep.headings += 1;
			forceNew = true;
			continue;
		}
		const last = doc.blocks[doc.blocks.length - 1];
		const en = enumOf(sent);
		if (en && last?.kind === "list" && !forceNew && en.n === last.items.length + 1 && en.rest.length) {
			const it = mkItem(en);
			last.items.push(it);
			note(it);
			continue;
		}
		if (en && en.n === 1 && en.rest.length) {
			const run = [];
			for (let j = i; j < sents.length; j++) {
				const e2 = enumOf(sents[j]);
				if (!e2 || e2.n !== run.length + 1 || !e2.rest.length) break;
				run.push(e2);
			}
			const lastBlock = doc.blocks[doc.blocks.length - 1];
			const cand = lastBlock && lastBlock.kind === "paragraph" && !forceNew ? lastBlock.sentences[lastBlock.sentences.length - 1] : void 0;
			if (run.length >= 2 && cand && !cand.amber && isLeadIn(cand.text)) {
				const para = lastBlock;
				para.sentences.pop();
				if (!para.sentences.length) doc.blocks.pop();
				const lb = {
					kind: "list",
					key: bkey(),
					lead: cand,
					items: []
				};
				doc.blocks.push(lb);
				for (const e of run) {
					const it = mkItem(e);
					lb.items.push(it);
					note(it);
				}
				rep.lists += 1;
				forceNew = true;
				i += run.length - 1;
				continue;
			}
		}
		const r = repair(sent);
		const s = sentenceFrom(sid(), text, seq, r, sent, "T0");
		openPara().sentences.push(s);
		note(s);
	}
	return {
		doc,
		report: rep
	};
}
const WORDNUM = {
	one: 1,
	two: 2,
	three: 3,
	four: 4,
	five: 5,
	six: 6,
	seven: 7,
	eight: 8,
	nine: 9,
	ten: 10,
	eleven: 11,
	twelve: 12,
	first: 1,
	second: 2,
	third: 3,
	fourth: 4,
	fifth: 5,
	sixth: 6
};
const num = (w) => w ? /^\d+$/.test(w) ? parseInt(w, 10) : WORDNUM[w.toLowerCase()] ?? NaN : NaN;
const unq = (s) => s.trim().replace(/^[“"'‘]+|[”"'’]+$/g, "").trim();
function parseScope(s) {
	const m = s.trim().match(/^(?:the )?(sentences?|paragraphs?|headings?|list items?|items?|the list|list)(?: (\w+)(?: (?:to|through|and) (\w+))?)?$/i);
	if (!m) return void 0;
	const w = m[1].toLowerCase().replace(/s$/, "");
	if (w === "list" || w === "the list") return m[2] ? void 0 : {
		unit: "list",
		from: 1
	};
	const unit = w === "list item" || w === "item" ? "item" : w;
	const from = num(m[2]);
	if (!Number.isFinite(from) || from < 1) return void 0;
	const to = m[3] ? num(m[3]) : void 0;
	if (m[3] && (!Number.isFinite(to) || to < from)) return void 0;
	return {
		unit,
		from,
		to
	};
}
const normaliseCmd = (t) => t.trim().replace(/[.?!]+$/, "").trim();
function parseDocCommand(t0) {
	const t = normaliseCmd(t0);
	let m;
	if (m = t.match(/^(?:in (sentence|paragraph|heading|item|list item) (\w+),?\s+)?change (.+?) to (.+?)(?: in (sentence|paragraph|heading|item|list item) (\w+))?$/i)) {
		const sc = m[1] ? parseScope(`${m[1]} ${m[2]}`) : m[5] ? parseScope(`${m[5]} ${m[6]}`) : void 0;
		if ((m[1] || m[5]) && !sc) return void 0;
		const x = unq(m[3]);
		const y = unq(m[4]);
		if (!x || !y || /^the (denominator|numerator|exponent|power)\b/i.test(x)) return void 0;
		return {
			k: "change",
			x,
			y,
			scope: sc
		};
	}
	if (m = t.match(/^delete (.+)$/i)) {
		const sc = parseScope(m[1]);
		return sc ? {
			k: "delete",
			scope: sc
		} : void 0;
	}
	if (m = t.match(/^restore(?: the)?(?: original)?(?: of)? (.+)$/i)) {
		const sc = parseScope(m[1]);
		return sc ? {
			k: "restore",
			scope: sc
		} : void 0;
	}
}
const refuse = (refuse_, code = "ambiguous_reference") => ({
	refuse: refuse_,
	code
});
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const sentWord = (u) => u.kind === "heading" ? `heading ${u.n}` : u.kind === "item" ? `list item ${u.n}` : `sentence ${u.n}`;
function unitSentence(doc, u) {
	const b = doc.blocks[u.block];
	if (b.kind === "heading") return b.s;
	if (b.kind === "paragraph") return b.sentences.find((s) => s.id === u.s.id);
	return u.lead ? b.lead : b.items.find((s) => s.id === u.s.id);
}
function scoped(doc, sc) {
	const us = unitsOf(doc);
	if (!sc) return us;
	const to = sc.to ?? sc.from;
	if (sc.unit === "sentence") {
		const r = us.filter((u) => u.kind === "sentence" && u.n >= sc.from && u.n <= to);
		const total = us.filter((u) => u.kind === "sentence").length;
		return r.length === to - sc.from + 1 ? r : `There is no sentence ${r.length ? to : sc.from}: the answer has ${total} sentence${total === 1 ? "" : "s"}.`;
	}
	if (sc.unit === "heading") {
		const r = us.filter((u) => u.kind === "heading" && u.n >= sc.from && u.n <= to);
		const total = us.filter((u) => u.kind === "heading").length;
		return r.length === to - sc.from + 1 ? r : `There is no heading ${sc.from}: the answer has ${total} heading${total === 1 ? "" : "s"}.`;
	}
	if (sc.unit === "paragraph") {
		const r = us.filter((u) => u.kind === "sentence" && !u.lead && u.para !== void 0 && u.para >= sc.from && u.para <= to);
		const paras = new Set(us.filter((u) => u.para !== void 0).map((u) => u.para));
		return r.length && [...paras].includes(sc.from) ? r : `There is no paragraph ${sc.from}: the answer has ${paras.size} paragraph${paras.size === 1 ? "" : "s"}.`;
	}
	if (sc.unit === "item") {
		if (doc.blocks.filter((b) => b.kind === "list").length > 1) return "There is more than one list, so “item” is ambiguous. Say which list by reading it first.";
		const r = us.filter((u) => u.kind === "item" && u.n >= sc.from && u.n <= to);
		const total = us.filter((u) => u.kind === "item").length;
		return r.length === to - sc.from + 1 ? r : `There is no list item ${sc.from}: the list has ${total} item${total === 1 ? "" : "s"}.`;
	}
	const lists = doc.blocks.map((b, i) => ({
		b,
		i
	})).filter((x) => x.b.kind === "list");
	if (lists.length !== 1) return lists.length ? "There is more than one list, so “the list” is ambiguous." : "There is no list in the answer.";
	return us.filter((u) => u.block === lists[0].i);
}
function applyEdit(base, cmd, seq) {
	const doc = clone(base);
	if (cmd.k === "change") {
		const target = scoped(doc, cmd.scope);
		if (typeof target === "string") return refuse(target);
		const re = new RegExp(`(?<![\\p{L}\\p{N}])${esc(cmd.x)}(?![\\p{L}\\p{N}])`, "giu");
		const hits = target.flatMap((u) => [...u.s.text.matchAll(re)].map((m) => ({
			u,
			at: m.index,
			len: m[0].length
		})));
		const where = cmd.scope ? cmd.scope.unit === "paragraph" ? `paragraph ${cmd.scope.from}` : `${cmd.scope.unit === "item" ? "list item" : cmd.scope.unit} ${cmd.scope.from}` : "the answer";
		if (!hits.length) return refuse(`I can't find “${cmd.x}” in ${where}. Nothing was changed.`);
		if (hits.length > 1) {
			const spots = [...new Set(hits.map((h) => sentWord(h.u)))];
			return refuse(spots.length > 1 ? `“${cmd.x}” appears ${hits.length} times in ${where}: in ${spots.join(" and in ")}. Which one do you mean? Say, for example, “change ${cmd.x} to ${cmd.y} in ${spots[0]}”. Nothing was changed.` : `“${cmd.x}” appears ${hits.length} times in ${spots[0]}. Say a longer phrase around the one you mean. Nothing was changed.`);
		}
		const h = hits[0];
		const s = unitSentence(doc, h.u);
		const was = s.text;
		let y = cmd.y;
		if (h.at === 0 && /^\p{Lu}/u.test(was)) y = y.replace(/^\p{L}/u, (c) => c.toUpperCase());
		s.text = `${was.slice(0, h.at)}${y}${was.slice(h.at + h.len)}`;
		s.edits = [...s.edits ?? [], {
			seq,
			from: cmd.x,
			to: cmd.y
		}];
		return {
			doc,
			label: `change “${cmd.x}” to “${cmd.y}” in ${sentWord(h.u)}`,
			touched: [s.id],
			removed: 0,
			note: `${sentWord(h.u)}`
		};
	}
	if (cmd.k === "restore") {
		const target = scoped(doc, cmd.scope);
		if (typeof target === "string") return refuse(target);
		const touched = [];
		for (const u of target) {
			const s = unitSentence(doc, u);
			if (s.text === s.original && !s.ai) continue;
			s.text = s.original;
			s.cls = u.kind === "sentence" ? "T0" : "T1";
			delete s.ai;
			delete s.aiBase;
			s.edits = [];
			touched.push(s.id);
		}
		if (!touched.length) return refuse("That is already the original wording. Nothing was changed.");
		return {
			doc,
			label: `restore the original of ${target.map(sentWord).join(", ")}`,
			touched,
			removed: 0,
			note: ""
		};
	}
	const target = scoped(doc, cmd.scope);
	if (typeof target === "string") return refuse(target);
	return removeUnits(doc, target.map((u) => u.s.id), cmd.scope.unit === "list" || cmd.scope.unit === "paragraph" || cmd.scope.unit === "heading", `delete ${cmd.scope.unit}${cmd.scope.unit === "list" ? "" : ` ${cmd.scope.from}${cmd.scope.to ? ` to ${cmd.scope.to}` : ""}`}`);
}
function removeUnits(doc, sids, wholeBlocks, label) {
	const gone = new Set(sids);
	const lists = doc.blocks.filter((b) => b.kind === "list");
	if (!wholeBlocks) {
		for (const l of lists) if (gone.has(l.lead.id)) return refuse("That sentence is the lead-in of the list. Delete the list, or change its words.");
	}
	let removed = 0;
	const blocks = [];
	for (const b of doc.blocks) if (b.kind === "heading") {
		if (gone.has(b.s.id)) removed += 1;
		else blocks.push(b);
	} else if (b.kind === "paragraph") {
		const keep = b.sentences.filter((s) => !gone.has(s.id));
		removed += b.sentences.length - keep.length;
		if (keep.length) blocks.push({
			...b,
			sentences: keep
		});
	} else if (gone.has(b.lead.id)) removed += 1 + b.items.length;
	else {
		const keep = b.items.filter((s) => !gone.has(s.id));
		removed += b.items.length - keep.length;
		blocks.push({
			...b,
			items: keep.map((it, k) => ({
				...it,
				n: k + 1
			}))
		});
	}
	if (!removed) return refuse("There is nothing to delete there.");
	return {
		doc: { blocks },
		label,
		touched: [],
		removed,
		note: ""
	};
}

// web/src/demos/writingClaims.ts
const FILLERS = /* @__PURE__ */ new Set([
	"um",
	"umm",
	"uh",
	"uhh",
	"er",
	"err",
	"erm",
	"hmm",
	"hm",
	"ah"
]);
const DOUBLE_OK = /* @__PURE__ */ new Set([
	"the",
	"a",
	"an",
	"of",
	"in",
	"on",
	"at",
	"to",
	"and",
	"for",
	"with",
	"by",
	"from",
	"as",
	"their",
	"its",
	"this"
]);
const ARTICLES = [["a", "an"]];
const AGREE = [
	["is", "are"],
	["was", "were"],
	["has", "have"],
	["does", "do"]
];
const PLURAL_V = /* @__PURE__ */ new Set([
	"are",
	"were",
	"have",
	"do"
]);
const PLURAL_Q$1 = /* @__PURE__ */ new Set([
	"many",
	"several",
	"few",
	"numerous",
	"these",
	"those"
]);
const NOT_PLAIN = /* @__PURE__ */ new Set([
	"of",
	"each",
	"every",
	"none",
	"either",
	"neither",
	"one",
	"and",
	"or",
	"nor",
	"if",
	"wish",
	"wished",
	"suppose",
	"though",
	"unless",
	"whether"
]);
const INVARIANT = /* @__PURE__ */ new Set([
	"series",
	"species",
	"news",
	"means",
	"mathematics",
	"physics",
	"economics",
	"politics",
	"athletics",
	"lens",
	"bus",
	"gas",
	"class",
	"glass",
	"crisis",
	"analysis",
	"basis",
	"thesis",
	"status",
	"census",
	"bonus",
	"focus",
	"virus",
	"chaos",
	"axis",
	"diabetes",
	"headquarters",
	"barracks",
	"works",
	"ethics",
	"measles"
]);
const isRegularPlural = (w) => /^[a-z]{3,}s$/.test(w) && !/(ss|us|is|ous)$/.test(w) && !INVARIANT.has(w);
const TENSE = [
	["is", "was"],
	["are", "were"],
	["has", "had"],
	["will", "would"],
	["does", "did"],
	["can", "could"],
	["shall", "should"],
	["am", "was"]
];
const SPELLING = [
	["recieved", "received"],
	["recieve", "receive"],
	["seperate", "separate"],
	["occured", "occurred"],
	["goverment", "government"],
	["teh", "the"],
	["adn", "and"],
	["definately", "definitely"],
	["wich", "which"],
	["untill", "until"],
	["begining", "beginning"],
	["revolutoin", "revolution"],
	["reveloution", "revolution"],
	["wheet", "wheat"],
	["farmres", "farmers"],
	["fertiliser", "fertilizer"],
	["fertilisers", "fertilizers"],
	["irrigaton", "irrigation"],
	["intresting", "interesting"],
	["yeild", "yield"],
	["yeilds", "yields"]
];
const INTRO = /* @__PURE__ */ new Set([
	"however",
	"therefore",
	"moreover",
	"furthermore",
	"thus",
	"hence",
	"finally",
	"firstly",
	"secondly",
	"thirdly",
	"first",
	"second",
	"third",
	"also",
	"then",
	"meanwhile",
	"additionally",
	"overall",
	"consequently",
	"similarly"
]);
const QUANT = {
	no: 0,
	none: 0,
	few: 1,
	little: 1,
	some: 2,
	several: 2,
	many: 3,
	numerous: 3,
	much: 3,
	most: 4,
	majority: 4,
	all: 5,
	every: 5,
	each: 5,
	everyone: 5,
	minority: 1,
	half: 3,
	both: 5
};
const MODAL = {
	might: 1,
	may: 1,
	could: 1,
	possibly: 1,
	perhaps: 1,
	sometimes: 1,
	rarely: 1,
	seems: 1,
	apparently: 1,
	allegedly: 1,
	reportedly: 1,
	probably: 2,
	likely: 2,
	should: 2,
	would: 2,
	often: 2,
	usually: 2,
	generally: 2,
	mostly: 2,
	mainly: 2,
	largely: 2,
	almost: 2,
	nearly: 2,
	about: 2,
	roughly: 2,
	approximately: 2,
	around: 2,
	can: 2,
	will: 3,
	must: 3,
	definitely: 3,
	certainly: 3,
	always: 3,
	clearly: 3,
	undoubtedly: 3,
	inevitably: 3
};
const NEG = /* @__PURE__ */ new Set([
	"not",
	"no",
	"never",
	"none",
	"nor",
	"neither",
	"cannot",
	"without",
	"n't",
	"nobody",
	"nothing",
	"nowhere",
	"hardly",
	"barely",
	"fail",
	"failed",
	"fails"
]);
const COMPAR = /* @__PURE__ */ new Set([
	"more",
	"less",
	"fewer",
	"higher",
	"lower",
	"greater",
	"greatest",
	"better",
	"worse",
	"larger",
	"smaller",
	"bigger",
	"faster",
	"slower",
	"than",
	"highest",
	"lowest",
	"best",
	"worst",
	"largest",
	"smallest",
	"least",
	"rather",
	"only",
	"twice",
	"double",
	"half"
]);
const CAUSAL = /* @__PURE__ */ new Set([
	"caused",
	"causes",
	"cause",
	"led",
	"leads",
	"lead",
	"resulted",
	"results",
	"result",
	"because",
	"due",
	"therefore",
	"so",
	"since",
	"increased",
	"increases",
	"decreased",
	"decreases",
	"raised",
	"raises",
	"reduced",
	"reduces",
	"contributed",
	"contributes",
	"enabled",
	"enables",
	"produced",
	"produces",
	"made",
	"makes",
	"forced",
	"allowed",
	"prevented",
	"improved",
	"worsened",
	"boosted",
	"despite",
	"although",
	"though",
	"while",
	"whereas",
	"but",
	"if",
	"unless",
	"until",
	"when",
	"after",
	"before"
]);
const NUMW = /* @__PURE__ */ new Set([
	"zero",
	"one",
	"two",
	"three",
	"four",
	"five",
	"six",
	"seven",
	"eight",
	"nine",
	"ten",
	"eleven",
	"twelve",
	"twenty",
	"thirty",
	"forty",
	"fifty",
	"sixty",
	"seventy",
	"eighty",
	"ninety",
	"hundred",
	"thousand",
	"lakh",
	"crore",
	"million",
	"billion",
	"first",
	"second",
	"third",
	"fourth",
	"fifth",
	"sixties",
	"seventies",
	"eighties",
	"nineties",
	"late",
	"early",
	"mid",
	"half",
	"percent",
	"twice"
]);
const TOKEN = /[\p{L}\p{N}]+(?:['’.,\-][\p{L}\p{N}]+)*|[^\s\p{L}\p{N}]/gu;
const isWord = (t) => /[\p{L}\p{N}]/u.test(t);
function tokens(s) {
	return (s.match(TOKEN) ?? []).map((t) => ({
		t,
		l: t.toLowerCase()
	}));
}
const stem = (w) => w.replace(/(?:ing|ed|es|s|d)$/, "");
const isNumber = (w) => /\d/.test(w) || NUMW.has(w);
function align(a, b) {
	const n = a.length;
	const m = b.length;
	const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
	for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i].l === b[j].l ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
	const out = [];
	let i = 0;
	let j = 0;
	while (i < n && j < m) if (a[i].l === b[j].l) out.push({
		op: "eq",
		a: a[i++],
		b: b[j++]
	});
	else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({
		op: "del",
		a: a[i++]
	});
	else out.push({
		op: "ins",
		b: b[j++]
	});
	while (i < n) out.push({
		op: "del",
		a: a[i++]
	});
	while (j < m) out.push({
		op: "ins",
		b: b[j++]
	});
	return out;
}
const pairHas = (pairs, x, y) => pairs.some(([p, q]) => p === x && q === y || p === y && q === x);
function safeHunk(h) {
	const dw = h.del.filter((t) => isWord(t.t));
	const iw = h.ins.filter((t) => isWord(t.t));
	const dp = h.del.filter((t) => !isWord(t.t));
	const ip = h.ins.filter((t) => !isWord(t.t));
	const quote = (ts) => `“${ts.map((t) => t.t).join(" ")}”`;
	if ((dw.length || iw.length) && dw.every((t) => FILLERS.has(t.l)) && iw.every((t) => FILLERS.has(t.l)) && [...dp, ...ip].every((t) => t.t === ",")) return `${iw.length && !dw.length ? "added" : "removed"} filler ${quote(dw.length ? dw : iw)}`;
	if (dw.length === 1 && !iw.length && !dp.length && !ip.length && DOUBLE_OK.has(dw[0].l) && (h.prev?.l === dw[0].l || h.next?.l === dw[0].l)) return `removed doubled “${dw[0].t}”`;
	if (iw.length === 1 && !dw.length && !dp.length && !ip.length && DOUBLE_OK.has(iw[0].l) && (h.prev?.l === iw[0].l || h.next?.l === iw[0].l)) return `doubled “${iw[0].t}” added`;
	if (dw.length === 1 && iw.length === 1 && !dp.length && !ip.length) {
		if (pairHas(ARTICLES, dw[0].l, iw[0].l)) return `“${dw[0].t}” → “${iw[0].t}” (article)`;
		if (pairHas(AGREE, dw[0].l, iw[0].l) && agreementOk(h, iw[0].l)) return `“${dw[0].t}” → “${iw[0].t}” (agreement with a clear subject)`;
		if (pairHas(SPELLING, dw[0].l, iw[0].l)) return `spelling “${dw[0].t}” → “${iw[0].t}”`;
	}
	if (!dw.length && !iw.length && (dp.length === 1 && dp[0].t === "." && !ip.length || ip.length === 1 && ip[0].t === "." && !dp.length) && !h.next) return "full stop at the end";
	if (!dw.length && !iw.length && (dp.length === 1 && dp[0].t === "," && !ip.length || ip.length === 1 && ip[0].t === "," && !dp.length) && h.prev && INTRO.has(h.prev.l) && h.at === 1) return `comma after “${h.prev.t}”`;
}
function agreementOk(h, verb) {
	if (h.ctx.some((t) => NOT_PLAIN.has(t.l))) return false;
	const p = h.prev?.l;
	if (!p) return false;
	let plural;
	if (p === "they" || p === "we" || p === "you") plural = true;
	else if (p === "he" || p === "she" || p === "it") plural = false;
	else if (p === "there") plural = h.next && PLURAL_Q$1.has(h.next.l) ? true : void 0;
	else if (isRegularPlural(p)) plural = true;
	return plural !== void 0 && PLURAL_V.has(verb) === plural;
}
const cmpWord = (r, o, more, less, other) => r > o ? more : r < o ? less : other;
function explain(h, afterSentenceStart) {
	const dw = h.del.filter((t) => isWord(t.t));
	const iw = h.ins.filter((t) => isWord(t.t));
	const before = h.del.map((t) => t.t).join(" ");
	const after = h.ins.map((t) => t.t).join(" ");
	const all = [...dw, ...iw];
	const sentence = (kind, why) => {
		const b = before ? `'${before}'` : "";
		const a = after ? `'${after}'` : "";
		return {
			kind,
			before,
			after,
			why: before && after ? `${b} became ${a}: ${why}.` : after ? `${a} was added: ${why}.` : `${b} was removed: ${why}.`
		};
	};
	if (all.some((t) => NEG.has(t.l) || /n't$/.test(t.l))) return sentence("negation", "a negation changes or reverses the claim");
	if (all.length && all.every((t) => t.l === "a" || t.l === "an") && h.next && (h.next.l === "few" || h.next.l === "little")) return sentence("quantifier", `'a ${h.next.l}' and '${h.next.l}' mean different things: a small amount versus hardly any`);
	const qd = dw.find((t) => t.l in QUANT);
	const qi = iw.find((t) => t.l in QUANT);
	if (qd || qi) return sentence("quantifier", qd && qi ? cmpWord(QUANT[qi.l], QUANT[qd.l], "a stronger quantity claim", "a weaker quantity claim", "a different quantity claim") : "a different quantity claim");
	const md = dw.find((t) => t.l in MODAL);
	const mi = iw.find((t) => t.l in MODAL);
	if (md || mi) return sentence("hedge", md && mi ? cmpWord(MODAL[mi.l], MODAL[md.l], "a stronger certainty", "a weaker certainty", "a different degree of certainty") : mi ? "it adds a degree of certainty" : "it removes a hedge or a modal");
	if (all.some((t) => isNumber(t.l))) return sentence("number", "a different number, date or amount");
	if (all.some((t) => COMPAR.has(t.l))) return sentence("comparative", "a different comparison");
	if (all.some((t) => CAUSAL.has(t.l))) return sentence("causal", "a different causal or logical link");
	const nameLike = (t) => /^\p{Lu}/u.test(t.t) && !afterSentenceStart;
	if (all.some(nameLike)) return sentence("name", "a different name");
	if (dw.length === 1 && iw.length === 1 && pairHas(AGREE, dw[0].l, iw[0].l)) return sentence("agreement", "a change of number: an agreement edit is safe only when the subject is clearly singular or plural and the new verb agrees with it");
	if (dw.length === 1 && iw.length === 1 && pairHas(TENSE, dw[0].l, iw[0].l)) return sentence("tense", "a different tense");
	if (dw.length === 1 && iw.length === 1 && stem(dw[0].l) === stem(iw[0].l)) return sentence("tense", "a different tense or number of the same word");
	if (!dw.length && !iw.length) return sentence("scope", "punctuation can change which words a clause applies to, so only a few kinds are allowed");
	return sentence("word", "an unlisted wording change: only listed edits are treated as meaning-preserving");
}
function claimDiff(before, after) {
	if (before === after) return {
		cls: "same",
		changes: [],
		reasons: [],
		safe: [],
		diff: tokens(before).map((t) => ({
			op: "eq",
			text: t.t
		}))
	};
	const a = tokens(before);
	const b = tokens(after);
	const ops = align(a, b);
	const diff = [];
	const hunks = [];
	const safe = [];
	const changes = [];
	let i = 0;
	let pos = 0;
	let apos = 0;
	const firstWord = (ts) => ts.findIndex((t) => isWord(t.t) && !FILLERS.has(t.l));
	const fa = firstWord(a);
	const fb = firstWord(b);
	let prev;
	while (i < ops.length) {
		const o = ops[i];
		if (o.op === "eq") {
			diff.push({
				op: "eq",
				text: o.b.t
			});
			if (o.a.t !== o.b.t) {
				if (o.a.t.slice(1) === o.b.t.slice(1) && (pos === fb || apos === fa) || o.a.l === "i") safe.push(`capital letter “${o.a.t}” → “${o.b.t}”`);
				else changes.push({
					kind: "name",
					before: o.a.t,
					after: o.b.t,
					why: `'${o.a.t}' became '${o.b.t}': a capital letter inside a sentence can mark a name, so it is not treated as a safe edit.`
				});
			}
			prev = o.b;
			pos++;
			apos++;
			i++;
			continue;
		}
		const h = {
			del: [],
			ins: [],
			prev,
			at: pos,
			ctx: b.slice(Math.max(0, pos - 3), pos)
		};
		while (i < ops.length && ops[i].op !== "eq") {
			const x = ops[i++];
			if (x.op === "del") {
				h.del.push(x.a);
				apos++;
			} else {
				h.ins.push(x.b);
				pos++;
			}
		}
		h.next = ops[i]?.b;
		h.del.forEach((t) => diff.push({
			op: "del",
			text: t.t
		}));
		h.ins.forEach((t) => diff.push({
			op: "ins",
			text: t.t
		}));
		hunks.push(h);
	}
	const words = (ts) => ts.filter((t) => isWord(t.t)).map((t) => t.l).sort().join("|");
	const ordered = (ts) => ts.filter((t) => isWord(t.t)).map((t) => t.l).join("|");
	if (hunks.length && words(a) === words(b) && ordered(a) !== ordered(b)) {
		const c = {
			kind: "order",
			before,
			after,
			why: `the same words in a different order: “${before}” became “${after}”, and order can change who did what`
		};
		return {
			cls: "T3",
			changes: [c],
			reasons: [c.why],
			safe: [],
			diff
		};
	}
	for (const h of hunks) {
		const s = safeHunk(h);
		if (s) safe.push(s);
		else changes.push(explain(h, h.at === 0));
	}
	if (changes.length) return {
		cls: "T3",
		changes,
		reasons: changes.map((c) => c.why),
		safe,
		diff
	};
	return {
		cls: "T2",
		changes: [],
		reasons: [],
		safe,
		diff
	};
}
function claimDelta(before, after) {
	const d = {
		added: 0,
		dropped: 0,
		changed: 0,
		held: []
	};
	for (const id of Object.keys(after)) if (!(id in before)) d.added += 1;
	else {
		const c = claimDiff(before[id], after[id]);
		if (c.cls === "T3") {
			d.changed += c.changes.length;
			d.held.push(...c.reasons);
		}
	}
	for (const id of Object.keys(before)) if (!(id in after)) d.dropped += 1;
	return d;
}
function diffSpeech(d) {
	const parts = [];
	let del = [];
	let ins = [];
	const flush = () => {
		if (del.length && ins.length) parts.push(`“${del.join(" ")}” changed to “${ins.join(" ")}”`);
		else if (del.length) parts.push(`removed “${del.join(" ")}”`);
		else if (ins.length) parts.push(`added “${ins.join(" ")}”`);
		del = [];
		ins = [];
	};
	for (const t of d.diff) if (t.op === "eq") flush();
	else if (t.op === "del") del.push(t.text);
	else ins.push(t.text);
	flush();
	if (!parts.length) parts.push(...d.safe);
	return parts.join("; ");
}

// web/src/demos/writingCut.ts
const CUT_RULE = "Suggestion rule (not a judgement of what matters): only whole sentences and list items are proposed for removal; nothing is rewritten. Sentences are ranked by how few key facts they carry (numbers and dates, capitalised names, comparisons, causes), and the least informative go first, later ones before earlier ones when tied. Headings, list lead-ins and sentences you kept are never proposed. Nothing is removed until you approve each cut.";
const CAUSE = /\b(because|led|caused|resulted|therefore|more|less|higher|lower|greater|increased|decreased|rose|fell|doubled|tripled)\b/i;
function keyFacts(text) {
	const toks = wordTokens(text);
	let n = 0;
	toks.forEach((t, i) => {
		if (/\d/.test(t)) n += 2;
		else if (i > 0 && /^\p{Lu}/u.test(t) && !/^(I|The|This|That|These|It|They)$/.test(t.replace(/[^\p{L}]/gu, ""))) n += 1;
	});
	if (CAUSE.test(text)) n += 1;
	return n;
}
function planCuts(doc, limit, protectedSids = []) {
	const total = countWords(doc);
	const us = unitsOf(doc);
	const cand = us.filter((u) => (u.kind === "item" || u.kind === "sentence" && !u.lead) && !protectedSids.includes(u.s.id));
	const pos = new Map(us.map((u, i) => [u.s.id, i]));
	const ranked = [...cand].sort((a, b) => keyFacts(a.s.text) - keyFacts(b.s.text) || pos.get(b.s.id) - pos.get(a.s.id));
	const chosen = [];
	let left = total;
	for (const u of ranked) {
		if (left <= limit) break;
		chosen.push(u);
		left -= wordTokens(u.s.text).length;
	}
	for (let i = chosen.length - 1; i >= 0; i--) {
		const w = wordTokens(chosen[i].s.text).length;
		if (left + w <= limit) {
			left += w;
			chosen.splice(i, 1);
		}
	}
	return {
		cuts: chosen.sort((a, b) => pos.get(a.s.id) - pos.get(b.s.id)).map((u) => ({
			sid: u.s.id,
			block: doc.blocks[u.block].key,
			text: u.s.text,
			words: wordTokens(u.s.text).length
		})),
		reachable: left <= limit,
		total
	};
}
const DANGLING = /* @__PURE__ */ new Set([
	"this",
	"that",
	"these",
	"those",
	"they",
	"it",
	"he",
	"she",
	"its",
	"their",
	"however",
	"such",
	"also",
	"thus",
	"therefore",
	"hence",
	"then",
	"moreover",
	"furthermore",
	"but",
	"and",
	"so",
	"yet",
	"both",
	"another",
	"consequently"
]);
const NUMBERS = {
	one: 1,
	two: 2,
	three: 3,
	four: 4,
	five: 5,
	six: 6,
	seven: 7,
	eight: 8,
	nine: 9,
	ten: 10
};
const leadCount = (text) => {
	const m = text.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten|\d+)\b(?:\s+\p{L}+)?/iu);
	if (!m) return void 0;
	const w = m[1].toLowerCase();
	return {
		word: m[0].trim(),
		n: NUMBERS[w] ?? parseInt(w, 10)
	};
};
function cutNotes(doc, cuts) {
	const out = {
		bySid: {},
		general: []
	};
	const proposed = new Set(cuts.filter((c) => c.status === "proposed").map((c) => c.sid));
	const us = unitsOf(doc);
	const idx = new Map(us.map((u, i) => [u.s.id, i]));
	const add = (sid, m) => out.bySid[sid] = [...out.bySid[sid] ?? [], m];
	for (const c of cuts.filter((x) => x.status === "proposed")) {
		const i = idx.get(c.sid);
		if (i === void 0) continue;
		const me = us[i];
		for (let j = i + 1; j < us.length && us[j].block === me.block; j++) {
			if (proposed.has(us[j].s.id)) continue;
			const first = wordTokens(us[j].s.text)[0] ?? "";
			if (DANGLING.has(first.toLowerCase().replace(/[^\p{L}]/gu, ""))) add(c.sid, `After cut ${c.n}, ${us[j].kind === "item" ? `list item ${us[j].n}` : `sentence ${us[j].n}`} would start with “${first.replace(/[^\p{L}]/gu, "")}” and may have lost what it refers to.`);
			break;
		}
	}
	const groups = [];
	doc.blocks.forEach((b, bi) => {
		if (b.kind === "heading") groups.push({
			text: b.s.text,
			units: []
		});
		else if (groups.length) groups[groups.length - 1].units.push(...us.filter((u) => u.block === bi));
	});
	for (const g of groups) if (g.units.length && g.units.every((u) => proposed.has(u.s.id))) out.general.push(`Heading “${g.text}” would be left with nothing under it. It is kept, not removed.`);
	for (const b of doc.blocks) {
		if (b.kind !== "list") continue;
		if (!cuts.some((c) => c.block === b.key)) continue;
		const remaining = b.items.filter((it) => !proposed.has(it.id)).length;
		if (b.items.length && remaining === 0) out.general.push(`The list lead-in “${b.lead.text}” would be left with no items. It is kept, not removed.`);
		const lc = leadCount(b.lead.text);
		if (lc && remaining > 0 && remaining !== lc.n) out.general.push(`Question: the lead-in says “${lc.word}” but ${remaining} item${remaining === 1 ? "" : "s"} would remain. Do you want to change the lead-in? SCRIBE will not change it for you.`);
	}
	return out;
}

// web/src/demos/writingPolish.ts
const FILLER = /* @__PURE__ */ new Set([
	"um",
	"umm",
	"uh",
	"uhh",
	"er",
	"err",
	"erm",
	"hmm"
]);
const DOUBLE = /* @__PURE__ */ new Set([
	"the",
	"a",
	"an",
	"of",
	"in",
	"on",
	"at",
	"to",
	"and",
	"for",
	"with",
	"by",
	"from",
	"as"
]);
const FIX = {
	recieved: "received",
	recieve: "receive",
	seperate: "separate",
	occured: "occurred",
	goverment: "government",
	teh: "the",
	adn: "and",
	definately: "definitely",
	wich: "which",
	untill: "until",
	begining: "beginning",
	wheet: "wheat",
	yeild: "yield",
	yeilds: "yields"
};
const PLURAL_Q = /* @__PURE__ */ new Set([
	"many",
	"several",
	"few",
	"numerous",
	"these",
	"those"
]);
const core = (w) => w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
const withCase = (from, to) => /^\p{Lu}/u.test(from) ? to.charAt(0).toUpperCase() + to.slice(1) : to;
const startsVowelSound = (w) => {
	const c = core(w);
	if (!c) return false;
	if (/^(hour|honest|honou?r|heir)/.test(c)) return true;
	if (/^(uni|use|usu|uti|eu|one|once|ubiq|ura)/.test(c)) return false;
	return /^[aeiou]/.test(c);
};
const reword = (x, to) => x.replace(/[\p{L}]+/u, (m) => withCase(m, to));
function safePolish(text) {
	const kept = [];
	for (const x of text.split(/\s+/).filter(Boolean)) {
		if (FILLER.has(core(x))) {
			const end = x.match(/[.!?]+$/)?.[0];
			if (end && kept.length && !/[.!?]$/.test(kept[kept.length - 1])) kept[kept.length - 1] += end;
			continue;
		}
		kept.push(x);
	}
	let w = kept;
	w = w.filter((x, i) => !(i > 0 && DOUBLE.has(core(x)) && core(w[i - 1]) === core(x) && !/[,;:.!?]$/.test(w[i - 1])));
	w = w.map((x, i) => {
		const c = core(x);
		const nx = w[i + 1];
		if (!nx) return x;
		if (c === "a" && startsVowelSound(nx)) return reword(x, "an");
		if (c === "an" && core(nx) && !startsVowelSound(nx)) return reword(x, "a");
		return x;
	});
	w = w.map((x, i) => {
		const c = core(x);
		if ((c === "is" || c === "was") && i > 0 && core(w[i - 1]) === "there" && PLURAL_Q.has(core(w[i + 1] ?? ""))) return reword(x, c === "is" ? "are" : "were");
		return x;
	});
	w = w.map((x) => FIX[core(x)] ? reword(x, FIX[core(x)]) : x);
	let out = w.join(" ");
	out = out.replace(/^\p{Ll}/u, (m) => m.toUpperCase());
	if (out && /[\p{L}\p{N}]$/u.test(out)) out += ".";
	return out;
}
function unsafeRewrite(text) {
	return text.replace(/\bmany farmers\b/gi, (m) => withCase(m, "most farmers"));
}
const simulatedPolisher = (text) => {
	const a = safePolish(text);
	return [a, unsafeRewrite(a)];
};
function planPolish(doc, polisher = simulatedPolisher) {
	const next = clone(doc);
	const items = [];
	const byId = /* @__PURE__ */ new Map();
	for (const b of next.blocks) {
		if (b.kind === "paragraph") b.sentences.forEach((s) => byId.set(s.id, s));
		if (b.kind === "list") [b.lead, ...b.items].forEach((s) => byId.set(s.id, s));
	}
	for (const u of unitsOf(doc)) {
		if (u.kind === "heading" || u.s.amber) continue;
		const s = byId.get(u.s.id);
		let cur = s.text;
		const item = { sid: s.id };
		for (const stage of polisher(cur)) {
			if (stage === cur) continue;
			const d = claimDiff(cur, stage);
			if (d.cls === "T2") {
				cur = stage;
				continue;
			}
			if (d.cls === "T3") item.held = {
				before: cur,
				after: stage,
				diff: d
			};
			break;
		}
		if (cur !== s.text) {
			item.applied = {
				before: s.text,
				text: cur,
				diff: claimDiff(s.text, cur)
			};
			s.aiBase = s.text;
			s.text = cur;
			s.cls = "T2";
			s.ai = "polish";
		}
		if (item.applied || item.held) items.push(item);
	}
	return {
		items,
		doc: next
	};
}

// web/src/demos/writing.ts
const BLOCK_TYPES = [
	TYPES.heading,
	TYPES.paragraph,
	TYPES.list
];
const isBlockNode = (n) => BLOCK_TYPES.includes(n.type);
const blockNodes = (store) => store.all().filter(isBlockNode);
const docFromNodes = (all) => ({ blocks: all.filter(isBlockNode).map((n) => n.payload) });
const docOf = (store) => docFromNodes(store.all());
const proposalsOf = (store) => store.all().filter((n) => n.type === TYPES.proposal);
const cutPlanOf = (store) => store.all().find((n) => n.type === TYPES.cutplan);
const refsOf = (store) => blockNodes(store)[0]?.source.utterances.map((r) => ({ ...r })) ?? [];
const ref = (e) => ({
	id: e.seq,
	span: [0, e.text.length]
});
const same = (a, b) => canonical(a ?? null) === canonical(b ?? null);
const TYPE_OF = {
	heading: TYPES.heading,
	paragraph: TYPES.paragraph,
	list: TYPES.list
};
const reports = /* @__PURE__ */ new WeakMap();
const editRecords = /* @__PURE__ */ new WeakMap();
function recordEdit(store, seq, before, after) {
	const m = editRecords.get(store) ?? /* @__PURE__ */ new Map();
	m.set(seq, changedKeys(before, after));
	editRecords.set(store, m);
}
const skippedEdits = /* @__PURE__ */ new WeakMap();
function replayCited(refs, entry, lenient = false, verify) {
	let doc = { blocks: [] };
	const applied = [];
	const skipped = [];
	let last = 0;
	for (const r of refs) {
		const e = entry(r.id);
		if (!e || r.id <= last || r.span[0] !== 0 || r.span[1] !== e.text.length) {
			if (lenient && e) continue;
			return "its sources are not cited whole and in order";
		}
		last = r.id;
		if (e.kind === "dictation") {
			doc = addDictation(doc, e.text, e.seq).doc;
			applied.push({
				id: r.id,
				span: [0, e.text.length]
			});
		} else if (e.kind === "command") {
			const cmd = parseDocCommand(normaliseCmd(entryBody(e)));
			const res = cmd ? applyEdit(doc, cmd, e.seq) : void 0;
			const faithful = !(lenient && verify && res && !("refuse" in res)) || canonical(verify.get(e.seq) ?? null) === canonical(changedKeys(doc, res.doc));
			if (res && !("refuse" in res) && faithful) {
				doc = res.doc;
				applied.push({
					id: r.id,
					span: [0, e.text.length]
				});
			} else if (res && !("refuse" in res)) skipped.push(`Your voice edit “${entryBody(e)}” (Layer A #${e.seq}) was NOT replayed: the same words name different sentences in your own dictation than they did when you said them, so nothing was deleted or changed. Say it again if you still want it.`);
			else if (lenient && cmd?.k === "restore") {} else if (lenient) skipped.push(`#${e.seq} “${entryBody(e)}” did not apply to your own words`);
			else return `Layer A #${e.seq} is not an edit that applies here`;
		} else if (lenient) skipped.push(`#${e.seq} is not dictation or a command`);
		else return `Layer A #${e.seq} is neither dictation nor a command`;
	}
	return {
		doc,
		applied,
		skipped
	};
}
function newNode(store, b, doc, refs) {
	return makeNode({
		type: TYPE_OF[b.kind],
		role: b.kind,
		payload: b,
		spoken_names: namesOf(doc, b.key),
		source: {
			utterances: refs.map((r) => ({
				...r,
				span: [...r.span]
			})),
			transform: blockTransform(b)
		},
		amber: blockAmber(b) || void 0,
		aiTouched: blockAi(b) || void 0
	}, store);
}
function planDocUpdate(store, next, refs, opts) {
	const byKey = new Map(blockNodes(store).map((n) => [n.payload.key, n]));
	const specs = [];
	const t = opts.transform;
	for (const b of next.blocks) {
		const n = byKey.get(b.key);
		if (!n) {
			const node = newNode(store, b, next, refs);
			specs.push({
				kind: "insert",
				target: node.id,
				node,
				transform: t,
				actor: opts.actor,
				label: `${opts.label}: ${b.kind}`
			});
			continue;
		}
		byKey.delete(b.key);
		if (!same(n.payload, b)) specs.push({
			kind: "replace_subtree",
			target: n.id,
			after: b,
			transform: t,
			actor: opts.actor,
			label: opts.label
		});
		const want = {
			utterances: refs,
			transform: blockTransform(b)
		};
		if (!same(n.source, want)) specs.push({
			kind: "set_attr",
			target: n.id,
			attr: "source",
			after: want,
			transform: t,
			actor: opts.actor,
			label: "record sources"
		});
		const names = namesOf(next, b.key);
		if (!same(n.spoken_names, names)) specs.push({
			kind: "set_attr",
			target: n.id,
			attr: "spoken_names",
			after: names,
			transform: "T0",
			actor: "system",
			label: "renumber"
		});
		if (!!n.amber !== blockAmber(b)) specs.push({
			kind: "set_attr",
			target: n.id,
			attr: "amber",
			after: blockAmber(b) || void 0,
			transform: "T0",
			actor: "system",
			label: blockAmber(b) ? "flag unread words" : "unread words resolved"
		});
		if (!!n.aiTouched !== blockAi(b)) specs.push({
			kind: "set_attr",
			target: n.id,
			attr: "aiTouched",
			after: blockAi(b) || void 0,
			transform: t,
			actor: opts.actor,
			label: blockAi(b) ? "mark AI-touched" : "no AI-touched text left"
		});
	}
	for (const n of byKey.values()) specs.push({
		kind: "delete",
		target: n.id,
		transform: "T0",
		actor: "student",
		label: `${opts.label}: remove ${n.spoken_names[0] ?? n.type}`
	});
	return specs;
}
function compileWriting(text, entry, store) {
	const cur = docOf(store);
	const { doc, report } = addDictation(cur, text, entry.seq);
	reports.set(store, report);
	const structural = report.headings > 0 || report.lists > 0;
	return planDocUpdate(store, doc, [...refsOf(store), ref(entry)], {
		transform: structural ? "T1" : "T0",
		actor: "student",
		label: "dictation"
	});
}
function planEdit(store, next, entry, label) {
	return planDocUpdate(store, next, [...refsOf(store), ref(entry)], {
		transform: "T0",
		actor: "student",
		label
	});
}
const sentenceNo = (doc, sid) => {
	const u = unitsOf(doc).find((x) => x.s.id === sid);
	return u ? u.kind === "item" ? `list item ${u.n}` : u.kind === "heading" ? `heading ${u.n}` : `sentence ${u.n}` : "a sentence that is gone";
};
function planPolishOps(store, polisher = simulatedPolisher) {
	const cur = docOf(store);
	const { items, doc } = planPolish(cur, polisher);
	const specs = planDocUpdate(store, doc, refsOf(store), {
		transform: "T2",
		actor: "ai_proposal",
		label: "simulated polish (T2)"
	});
	const existing = proposalsOf(store);
	let n = existing.reduce((m, p) => Math.max(m, p.payload.n), 0);
	const held = [];
	const skipped = [];
	const nodes = blockNodes(store);
	for (const it of items) {
		if (!it.held) continue;
		const dup = existing.find((p) => p.payload.sid === it.sid && p.payload.before === it.held.before && p.payload.after === it.held.after && p.payload.status !== "approved");
		if (dup) {
			skipped.push(`change ${dup.payload.n} (${dup.payload.status})`);
			continue;
		}
		n += 1;
		const host = nodes.find((b) => unitsOf({ blocks: [b.payload] }).some((u) => u.s.id === it.sid));
		const payload = {
			kind: "proposal",
			n,
			sid: it.sid,
			before: it.held.before,
			after: it.held.after,
			reason: it.held.diff.reasons,
			status: "held",
			by: SIMULATED_LABEL
		};
		const node = makeNode({
			type: TYPES.proposal,
			role: "proposal",
			payload,
			spoken_names: [`change ${n}`],
			derived_from: host ? [host.id] : [],
			source: {
				utterances: [],
				transform: "T3"
			},
			aiTouched: true
		}, store);
		specs.push({
			kind: "insert",
			target: node.id,
			node,
			transform: "T3",
			actor: "ai_proposal",
			label: `hold change ${n} (T3, ${SIMULATED_LABEL})`
		});
		held.push({
			n,
			sid: it.sid,
			before: it.held.before,
			after: it.held.after,
			reasons: it.held.diff.reasons
		});
	}
	return {
		specs,
		applied: items.filter((i) => i.applied),
		held,
		skipped
	};
}
function findProposal(store, n) {
	return proposalsOf(store).find((p) => p.payload.n === n);
}
function staleReason(store, p) {
	const u = unitsOf(docOf(store)).find((x) => x.s.id === p.sid);
	if (!u) return `Change ${p.n} is stale: its sentence is no longer in the answer.`;
	if (u.s.text !== p.before) return `Change ${p.n} is stale: ${sentenceNo(docOf(store), p.sid)} was edited after the change was proposed, so it is not applied.`;
}
function setText(doc, sid, f) {
	const d = clone(doc);
	for (const b of d.blocks) {
		const s = (b.kind === "heading" ? [b.s] : b.kind === "paragraph" ? b.sentences : [b.lead, ...b.items]).find((x) => x.id === sid);
		if (s) f(s);
	}
	return d;
}
function planApprove(store, n) {
	const p = findProposal(store, n);
	if (!p) return {
		refuse: `There is no change ${n}.`,
		code: "ambiguous_reference"
	};
	if (p.payload.status !== "held") return {
		refuse: `Change ${n} was already ${p.payload.status}.`,
		code: "stale_base"
	};
	const stale = staleReason(store, p.payload);
	if (stale) return {
		refuse: stale,
		code: "stale_base"
	};
	const specs = planDocUpdate(store, setText(docOf(store), p.payload.sid, (s) => {
		s.aiBase = s.text;
		s.text = p.payload.after;
		s.cls = "T3";
		s.ai = "approved";
	}), refsOf(store), {
		transform: "T3",
		actor: "student",
		label: `approve change ${n} (T3)`
	});
	specs.push({
		kind: "replace_subtree",
		target: p.id,
		after: {
			...p.payload,
			status: "approved"
		},
		transform: "T3",
		actor: "student",
		label: `approve change ${n}`
	});
	return {
		specs,
		sid: p.payload.sid
	};
}
function planReject(store, n) {
	const p = findProposal(store, n);
	if (!p) return {
		refuse: `There is no change ${n}.`,
		code: "ambiguous_reference"
	};
	if (p.payload.status !== "held") return {
		refuse: `Change ${n} was already ${p.payload.status}.`,
		code: "stale_base"
	};
	return { specs: [{
		kind: "replace_subtree",
		target: p.id,
		after: {
			...p.payload,
			status: "rejected"
		},
		transform: "T0",
		actor: "student",
		label: `reject change ${n}`
	}] };
}
function planCutOps(store, limit) {
	const doc = docOf(store);
	if (!doc.blocks.length) return {
		refuse: "There is no answer to shorten yet.",
		code: "ambiguous_reference"
	};
	const old = cutPlanOf(store);
	const kept = old ? old.payload.cuts.filter((c) => c.status === "kept").map((c) => c.sid) : [];
	const protectedSids = [.../* @__PURE__ */ new Set([...old?.payload.protectedSids ?? [], ...kept])];
	const plan = planCuts(doc, limit, protectedSids);
	if (plan.total <= limit) return {
		refuse: `The answer is ${plan.total} words, which is already within ${limit}. Nothing to cut.`,
		code: "ambiguous_reference"
	};
	const payload = {
		kind: "cutplan",
		limit,
		rule: CUT_RULE,
		protectedSids,
		reachable: plan.reachable,
		cuts: plan.cuts.map((c, i) => ({
			n: i + 1,
			sid: c.sid,
			block: c.block,
			text: c.text,
			words: c.words,
			status: "proposed"
		}))
	};
	const specs = [];
	if (old) specs.push({
		kind: "replace_subtree",
		target: old.id,
		after: payload,
		transform: "T3",
		actor: "ai_proposal",
		label: `re-plan the cuts for ${limit} words`
	});
	else {
		const node = makeNode({
			type: TYPES.cutplan,
			role: "cutplan",
			payload,
			spoken_names: ["the cut plan", "cut plan"],
			source: {
				utterances: [],
				transform: "T3"
			},
			aiTouched: true
		}, store);
		specs.push({
			kind: "insert",
			target: node.id,
			node,
			transform: "T3",
			actor: "ai_proposal",
			label: `propose cuts for ${limit} words (T3, a suggestion)`
		});
	}
	return {
		specs,
		payload,
		total: plan.total
	};
}
function cutStale(store, sid, text) {
	const u = unitsOf(docOf(store)).find((x) => x.s.id === sid);
	if (!u) return "That sentence is no longer in the answer.";
	if (u.s.text !== text) return `${sentenceNo(docOf(store), sid)} was edited after the cut was proposed, so the cut is stale. Plan the cuts again.`;
}
function planCutDecision(store, n, decision) {
	const plan = cutPlanOf(store);
	if (!plan) return {
		refuse: "There is no cut plan. Say “make it a 150-word exam answer” first.",
		code: "ambiguous_reference"
	};
	const cut = plan.payload.cuts.find((c) => c.n === n);
	if (!cut) return {
		refuse: `There is no cut ${n}.`,
		code: "ambiguous_reference"
	};
	if (cut.status !== "proposed") return {
		refuse: `Cut ${n} was already ${cut.status}.`,
		code: "stale_base"
	};
	const nextPlan = {
		...plan.payload,
		cuts: plan.payload.cuts.map((c) => c.n === n ? {
			...c,
			status: decision === "approve" ? "approved" : "kept"
		} : c)
	};
	const specs = [];
	if (decision === "approve") {
		const stale = cutStale(store, cut.sid, cut.text);
		if (stale) return {
			refuse: stale,
			code: "stale_base"
		};
		const res = removeForCut(store, cut.sid);
		if ("refuse" in res) return res;
		specs.push(...planDocUpdate(store, res.doc, refsOf(store), {
			transform: "T3",
			actor: "student",
			label: `approve cut ${n} (T3)`
		}));
	}
	specs.push({
		kind: "replace_subtree",
		target: plan.id,
		after: nextPlan,
		transform: decision === "approve" ? "T3" : "T0",
		actor: "student",
		label: `${decision} cut ${n}`
	});
	return {
		specs,
		sid: cut.sid
	};
}
function removeForCut(store, sid) {
	const r = removeUnits(clone(docOf(store)), [sid], false, "cut");
	return "refuse" in r ? {
		refuse: r.refuse,
		code: r.code
	} : { doc: r.doc };
}
function aiClaimDelta(store) {
	return aiClaimDeltaOf(docOf(store));
}
function aiClaimDeltaOf(doc) {
	const before = {};
	const after = {};
	for (const u of unitsOf(doc)) if (u.s.ai) {
		before[u.s.id] = u.s.aiBase ?? u.s.original;
		after[u.s.id] = u.s.text;
	}
	return claimDelta(before, after);
}
const rank = [
	"invalid",
	"conflict",
	"unchecked",
	"consistent",
	"verified"
];
const worst = (checks) => checks.reduce((w, c) => rank.indexOf(c.verdict) < rank.indexOf(w) ? c.verdict : w, "verified");
const NOTATION_ONLY = (mode, what) => ({
	checker: "notation.wellformed@1",
	verdict: "unchecked",
	detail: `${what} Content checks are off in ${mode} mode.`
});
function validateWriting(node, store) {
	const mode = store.mode;
	const content = can(mode, "consistency_feedback");
	let checks = [];
	if (isBlockNode(node)) {
		const b = node.payload;
		if (!content) checks = [NOTATION_ONLY(mode, `Your words are kept as said${b.kind === "heading" ? " (the heading words are registered structure)" : ""}.`)];
		else {
			checks = [{
				checker: "writing.facts@1",
				verdict: "unchecked",
				detail: `${NO_FACTS} This is your own claim.`
			}];
			const all = b.kind === "heading" ? [b.s] : b.kind === "paragraph" ? b.sentences : [b.lead, ...b.items];
			const polished = all.filter((s) => s.ai === "polish").length;
			const approved = all.filter((s) => s.ai === "approved").length;
			if (polished) checks.push({
				checker: "writing.claimdiff@1",
				verdict: "consistent",
				detail: `${polished} sentence${polished === 1 ? "" : "s"} polished by the simulator (T2). The claim diff found only edits from a closed list of meaning-preserving changes. It is a word-level heuristic: Consistent, never Verified.`
			});
			if (approved) checks.push({
				checker: "writing.claimdiff@1",
				verdict: "unchecked",
				detail: `${approved} sentence${approved === 1 ? "" : "s"} changed by a content change you approved yourself (T3). SCRIBE did not check it.`
			});
			const un = all.filter((s) => s.amber);
			if (un.length) checks.push({
				checker: "parser@1",
				verdict: "unchecked",
				detail: `${un.length} sentence${un.length === 1 ? "" : "s"} kept exactly as typed: a possible self-correction was not applied because it was not certain. It is in the review queue.`
			});
		}
	} else if (node.type === TYPES.proposal) {
		const p = node.payload;
		const doc = docOf(store);
		if (p.status === "held") {
			const stale = staleReason(store, p);
			checks = stale ? [{
				checker: "writing.claimdiff@1",
				verdict: "unchecked",
				detail: stale
			}] : [{
				checker: "writing.claimdiff@1",
				verdict: "conflict",
				detail: `${SIMULATED_LABEL} proposed a change to ${sentenceNo(doc, p.sid)} that the claim diff classes as T3: ${p.reason.join("; ")} It is held; your words are kept.`,
				where: [sentenceNo(doc, p.sid)],
				question: `Approve change ${p.n}, reject it, or read it first?`
			}];
		} else checks = [{
			checker: "writing.claimdiff@1",
			verdict: "unchecked",
			detail: p.status === "approved" ? "You approved this content change (T3). SCRIBE did not check it." : "You rejected this change. Your words were kept."
		}];
	} else if (node.type === TYPES.cutplan) {
		const p = node.payload;
		const doc = docOf(store);
		const words = countWords(doc);
		const open = p.cuts.filter((c) => c.status === "proposed").length;
		checks = [{
			checker: "writing.wordcount@1",
			verdict: "verified",
			detail: `Word count: ${words} (headings, sentences and list items; list numbers are not counted). This is an exact count, and it is all that is verified.`
		}];
		checks.push(words <= p.limit ? {
			checker: "writing.limit@1",
			verdict: "verified",
			detail: `Within the limit of ${p.limit} words.`
		} : {
			checker: "writing.limit@1",
			verdict: "conflict",
			detail: `The limit of ${p.limit} words is not met: ${words} words remain, ${words - p.limit} too many.`
		});
		if (open) checks.push({
			checker: "writing.cuts@1",
			verdict: "unchecked",
			detail: `${open} cut${open === 1 ? " is" : "s are"} waiting for your decision. Nothing is removed until you approve it.`,
			question: "Approve or keep each cut."
		});
	}
	return {
		status: checks.length ? worst(checks) : "unchecked",
		checks
	};
}
const kindOfType = (t) => t.replace("writing.", "");
const groundBlock = (node, ctx) => {
	const refs = node.source.utterances;
	const r = replayCited(refs, ctx.entry, false);
	if (typeof r === "string") return r;
	const mine = ctx.nodes().filter(isBlockNode);
	if (mine.some((n) => canonical(n.source.utterances) !== canonical(refs))) return "the blocks of the answer do not all cite the same words";
	const keys = mine.map((n) => n.payload?.key);
	if (canonical(keys) !== canonical(r.doc.blocks.map((b) => b.key))) return "the answer has blocks that the cited words do not produce, or lacks blocks they do";
	const b = r.doc.blocks.find((x) => x.key === node.payload?.key);
	if (!b || b.kind !== kindOfType(node.type)) return "its block is not one the words produce";
	return {
		payload: b,
		spoken_names: namesOf(r.doc, b.key),
		role: b.kind,
		amber: blockAmber(b) || void 0
	};
};
const WRITING_GROUNDING = {
	[TYPES.heading]: groundBlock,
	[TYPES.paragraph]: groundBlock,
	[TYPES.list]: groundBlock
};
function recompileForMode(store) {
	if (store.mode === "practice") {
		skippedEdits.delete(store);
		return [];
	}
	skippedEdits.set(store, []);
	const all = store.all();
	const nodes = all.filter(isBlockNode);
	const extras = all.filter((n) => n.type === TYPES.proposal || n.type === TYPES.cutplan);
	if (!extras.length && nodes.every((n) => !store.withheld(n.id))) return [];
	const specs = [];
	const r = replayCited(refsOf(store), (s) => store.ledger.get(s), true, editRecords.get(store) ?? /* @__PURE__ */ new Map());
	if (typeof r === "string") return [];
	skippedEdits.set(store, r.skipped);
	for (const n of [...extras, ...nodes]) specs.push({
		kind: "delete",
		target: n.id,
		transform: "T0",
		actor: "student",
		label: `recompile for ${store.mode} mode: remove ${n.spoken_names[0] ?? n.type}`
	});
	for (const b of r.doc.blocks) {
		const node = newNode(store, b, r.doc, r.applied);
		specs.push({
			kind: "insert",
			target: node.id,
			node,
			transform: blockTransform(b) === "T0" ? "T0" : "T1",
			actor: "system",
			label: `recompile for ${store.mode} mode: ${b.kind}`
		});
	}
	return specs;
}

// web/src/demos/writingModule.ts
const q = (s) => `“${s}”`;
const qs = (s) => q(s.replace(/[.!?]+$/, ""));
const NOTATION_NOTE = (mode) => `Notation checks only in ${mode} mode: no feedback.`;
const lastEntry = (store) => store.ledger.all()[store.ledger.all().length - 1];
const ok = (say, change, kind = "command", politeness = "polite") => ({
	ok: true,
	say,
	politeness,
	kind,
	change
});
const bad = (say, code) => ({
	ok: false,
	say,
	politeness: "polite",
	kind: "error",
	code
});
const noted = /* @__PURE__ */ new WeakMap();
const notes = {
	set: (store, text) => void noted.set(store, {
		text,
		mode: store.mode
	}),
	get: (store) => store.lastChange && noted.get(store)?.mode === store.mode ? noted.get(store).text : void 0
};
function provenance(u) {
	const s = u.s;
	const bits = [];
	for (const k of s.struck ?? []) bits.push(`You said ${q(k.text)}, then ${q(k.marker)}, and corrected it (Layer A #${s.seq}, characters ${k.span[0]} to ${k.span[1]}).`);
	if (s.amber) bits.push("Kept exactly as typed: a possible self-correction was not applied.");
	if (s.ai === "polish") bits.push(`Polished by the simulator (T2); it was ${q(s.aiBase ?? "")}.`);
	if (s.ai === "approved") bits.push(`A content change you approved (T3); it was ${q(s.aiBase ?? "")}.`);
	for (const e of s.edits ?? []) bits.push(`You changed ${q(e.from)} to ${q(e.to)}.`);
	return bits.join(" ");
}
const unitName = (u) => u.kind === "heading" ? `Heading ${u.n}` : u.kind === "item" ? `List item ${u.n}` : u.lead ? `Sentence ${u.n} (the list lead-in)` : `Sentence ${u.n}`;
function describeBlock(b, doc, level = "brief") {
	const us = unitsOf(doc).filter((u) => doc.blocks[u.block].key === b.key);
	if (b.kind === "heading") return `Heading ${us[0].n}: ${b.s.text}.`;
	if (b.kind === "paragraph") {
		const head = `Paragraph ${us[0].para}, ${b.sentences.length} sentence${b.sentences.length === 1 ? "" : "s"}.`;
		return level === "structural" ? head : `${head} ${us.map((u) => `${unitName(u)}: ${u.s.text}`).join(" ")}`;
	}
	const head = `The list, ${b.items.length} item${b.items.length === 1 ? "" : "s"}. Lead-in: ${b.lead.text}`;
	return level === "structural" ? head : `${head} ${us.filter((u) => u.kind === "item").map((u) => `Item ${u.n}: ${u.s.text}`).join(" ")}`;
}
function describeWriting(node, level, store) {
	const doc = docOf(store);
	switch (node.type) {
		case TYPES.heading:
		case TYPES.paragraph:
		case TYPES.list: return describeBlock(node.payload, doc, level);
		case TYPES.proposal: {
			const p = node.payload;
			return `Change ${p.n}, ${p.status}: ${q(p.before)} would become ${q(p.after)}. ${p.reason.join(" ")} (${SIMULATED_LABEL}.)`;
		}
		case TYPES.cutplan: {
			const p = node.payload;
			return `The cut plan for ${p.limit} words: ${p.cuts.length} cut${p.cuts.length === 1 ? "" : "s"}, ${p.cuts.filter((c) => c.status === "proposed").length} waiting for your decision. ${countWords(doc)} words now.`;
		}
	}
	return node.type;
}
function snapshot(store) {
	return {
		doc: docOf(store),
		held: JSON.stringify([proposalsOf(store).map((p) => [p.payload.n, p.payload.status]), cutPlanOf(store)?.payload.cuts.map((c) => [c.n, c.status])])
	};
}
function readChanged(before, after) {
	const b = new Map(unitsOf(before).map((u) => [u.s.id, u]));
	const a = unitsOf(after);
	const out = [];
	for (const u of a) {
		const o = b.get(u.s.id);
		if (!o) out.push(`${unitName(u)} is new: ${qs(u.s.text)}.`);
		else if (o.s.text !== u.s.text) out.push(`${unitName(u)} now reads ${qs(u.s.text)}. It was ${qs(o.s.text)}.`);
	}
	const now = new Set(a.map((u) => u.s.id));
	for (const [id, u] of b) if (!now.has(id)) out.push(`${qs(u.s.text)} is gone.`);
	if (out.length > 6) return `${out.slice(0, 5).join(" ")} And ${out.length - 5} more changes.`;
	return out.join(" ");
}
function doneRead(engine, label, before, extra = "") {
	const store = engine.store;
	const changed = readChanged(before.doc, docOf(store));
	const say = `${label} ${changed || "The text of the answer did not change."}${extra ? ` ${extra}` : ""}`.trim();
	notes.set(store, `${changed || "The text of the answer did not change."}${extra ? ` ${extra}` : ""}`.trim());
	return ok(say, store.lastChange);
}
const ONES = {
	zero: 0,
	one: 1,
	two: 2,
	three: 3,
	four: 4,
	five: 5,
	six: 6,
	seven: 7,
	eight: 8,
	nine: 9,
	ten: 10,
	eleven: 11,
	twelve: 12,
	thirteen: 13,
	fourteen: 14,
	fifteen: 15,
	sixteen: 16,
	seventeen: 17,
	eighteen: 18,
	nineteen: 19
};
const TENS = {
	twenty: 20,
	thirty: 30,
	forty: 40,
	fifty: 50,
	sixty: 60,
	seventy: 70,
	eighty: 80,
	ninety: 90
};
function numberOf(w) {
	const t = w.trim().toLowerCase();
	if (/^\d+$/.test(t)) return parseInt(t, 10);
	let total = 0;
	let cur = 0;
	for (const p of t.split(/[\s-]+/).filter((x) => x && x !== "and")) if (p in ONES) cur += ONES[p];
	else if (p in TENS) cur += TENS[p];
	else if (p === "hundred") cur = (cur || 1) * 100;
	else return NaN;
	total += cur;
	return total;
}
const refused = (r) => bad(r.refuse, r.code);
function cutSpeech(store) {
	const plan = cutPlanOf(store);
	if (!plan) return "";
	const p = plan.payload;
	const doc = docOf(store);
	const notesFor = cutNotes(doc, p.cuts);
	return `${p.cuts.filter((c) => c.status === "proposed").map((c) => `Cut ${c.n}, ${c.words} words, you would lose the claim ${q(c.text)}.${(notesFor.bySid[c.sid] ?? []).map((m) => ` Warning: ${m}`).join("")}`).join(" ")}${notesFor.general.length ? ` ${notesFor.general.join(" ")}` : ""}`.trim();
}
function limitLine(store) {
	const plan = cutPlanOf(store);
	if (!plan) return "";
	const words = countWords(docOf(store));
	const open = plan.payload.cuts.filter((c) => c.status === "proposed").length;
	if (words <= plan.payload.limit) return `${words} words now (an exact count): within the limit of ${plan.payload.limit}.`;
	return `${words} words remain (an exact count) and the limit of ${plan.payload.limit} is not met: ${words - plan.payload.limit} too many.${open ? "" : " Say “plan the cuts again” for new suggestions that protect the sentences you kept."}`;
}
function checkReport(engine) {
	requireCap(engine.mode, "consistency_feedback", "Checking your answer");
	const store = engine.store;
	const doc = docOf(store);
	if (!doc.blocks.length) return bad("Dictate the answer first.");
	const heads = doc.blocks.filter((b) => b.kind === "heading").length;
	const paras = doc.blocks.filter((b) => b.kind === "paragraph").length;
	const lists = doc.blocks.filter((b) => b.kind === "list");
	const sents = unitsOf(doc).filter((u) => u.kind === "sentence").length;
	const amber = unitsOf(doc).filter((u) => u.s.amber).length;
	const held = proposalsOf(store).filter((p) => p.payload.status === "held");
	const open = cutPlanOf(store)?.payload.cuts.filter((c) => c.status === "proposed").length ?? 0;
	const delta = aiClaimDelta(store);
	const parts = [
		`Structure: ${heads} heading${heads === 1 ? "" : "s"}, ${paras} paragraph${paras === 1 ? "" : "s"}, ${sents} sentence${sents === 1 ? "" : "s"}${lists.length ? `, a list of ${lists.map((l) => l.kind === "list" ? l.items.length : 0).join(" and ")} items` : ""}. ${countWords(doc)} words (an exact count).`,
		`${NO_FACTS} Every sentence is Not checked for facts.`,
		`Claim diff (a word-level heuristic, never Verified): ${delta.added} added claims, ${delta.dropped} dropped, ${delta.changed} changed in the text of the answer now${held.length ? `; ${held.length} held change${held.length === 1 ? "" : "s"} would change claims and ${held.length === 1 ? "is" : "are"} not applied` : ""}.`
	];
	if (held.length) parts.push(`Waiting for you: ${held.map((p) => `change ${p.payload.n}`).join(", ")}.`);
	if (open) parts.push(`${open} cut${open === 1 ? " is" : "s are"} waiting for your decision.`);
	if (amber) parts.push(`${amber} sentence${amber === 1 ? "" : "s"} kept exactly as typed (amber), because a possible self-correction was not certain.`);
	return ok(parts.join(" "), void 0, "command", held.length || amber ? "assertive" : "polite");
}
function writingCommand(t, engine) {
	const store = engine.store;
	const doc = docOf(store);
	let m;
	const before0 = snapshot(store);
	const u = engine.undoStep(t);
	if (u && "ok" in u) return u;
	if (u) return doneRead(engine, u.label, before0, before0.held !== snapshot(store).held ? heldNow(store) : "");
	if (/^(?:what (?:was|were) skipped|read (?:the )?skipped (?:edits|changes))$/i.test(t)) {
		const sk = skippedEdits.get(store) ?? [];
		return ok(sk.length ? sk.join(" ") : "Every voice edit you made was replayed on your own words. Nothing was skipped.");
	}
	if (/^(?:read (?:back )?)?what (?:has )?changed(?: in detail| briefly| slowly| structurally)?$/i.test(t)) return ok(notes.get(store) ?? "Nothing has changed yet.");
	if (/^(?:polish|proofread|tidy up|clean up)(?: (?:my|the|this) (?:answer|text|writing|essay|work)| it)?$/i.test(t)) {
		requireCap(engine.mode, "polish", "Polishing your answer");
		if (!doc.blocks.length) return bad("Dictate the answer first.");
		const before = snapshot(store);
		const plan = planPolishOps(store);
		if (!plan.specs.length) return ok(`${SIMULATED_LABEL}: nothing to polish.${plan.skipped.length ? ` Already held or decided: ${plan.skipped.join(", ")}.` : ""}`);
		const change = store.apply(plan.specs, "simulated polish");
		const nApplied = plan.applied.length;
		const diffs = plan.applied.slice(0, 4).map((i) => `${sentenceNo(docOf(store), i.sid)}: ${diffSpeech(i.applied.diff)}`).join("; ");
		let say = `${SIMULATED_LABEL}. Applied ${nApplied} safe change${nApplied === 1 ? "" : "s"} (T2: only edits from a closed meaning-preserving list; shown as a diff, undoable, Consistent at most).`;
		if (diffs) say += ` ${diffs}${nApplied > 4 ? `; and ${nApplied - 4} more` : ""}.`;
		if (plan.held.length) {
			say += ` Held ${plan.held.length} change${plan.held.length === 1 ? "" : "s"} as T3, because the claim diff found a change of meaning. Your words are kept in the text.`;
			for (const h of plan.held) say += ` Change ${h.n} to ${sentenceNo(docOf(store), h.sid)}: ${h.reasons.join(" ")}`;
			say += " Say “read change 1”, “approve change 1” or “reject change 1”.";
		}
		if (plan.skipped.length) say += ` Already held or decided, not repeated: ${plan.skipped.join(", ")}.`;
		const delta = aiClaimDelta(store);
		say += ` Claim diff of the text now in your answer (a word-level heuristic): ${delta.added} added claims, ${delta.dropped} dropped.`;
		say += ` ${UNSAFE_NOTE}`;
		notes.set(store, readChanged(before.doc, docOf(store)) || "Only held changes were added; the text did not change.");
		return ok(say, change, "command", plan.held.length ? "assertive" : "polite");
	}
	if (m = t.match(/^(approve|reject|read) (?:the )?(?:change|edit|proposal) (\w+)$/i)) {
		const n = /^\d+$/.test(m[2]) ? parseInt(m[2], 10) : toInt(m[2]);
		const verb = m[1].toLowerCase();
		requireCap(engine.mode, "content_proposals", verb === "approve" ? "Approving a content change" : "Held changes");
		const p = Number.isFinite(n) ? findProposal(store, n) : void 0;
		if (!p) return bad(`There is no change ${m[2]}.`, "ambiguous_reference");
		if (verb === "read") {
			const d = claimDiff(p.payload.before, p.payload.after);
			const stale = p.payload.status === "held" ? staleNote(store, p.payload) : "";
			return ok(`Change ${n} to ${sentenceNo(docOf(store), p.payload.sid)}, ${p.payload.status}, from ${SIMULATED_LABEL}. It would turn ${q(p.payload.before)} into ${q(p.payload.after)}: ${diffSpeech(d)}. Why it is held: ${p.payload.reason.join(" ")}${stale} Your sentence ${p.payload.status === "approved" ? "now has the new wording" : "keeps your wording"}.`);
		}
		const before = snapshot(store);
		if (verb === "approve") {
			const plan = planApprove(store, n);
			if ("refuse" in plan) return refused(plan);
			store.apply(plan.specs, `approve change ${n}`);
			return doneRead(engine, `Approved change ${n}. This is a content change (T3) that you decided, so it is marked as AI-touched. Undo restores your wording.`, before);
		}
		const plan = planReject(store, n);
		if ("refuse" in plan) return refused(plan);
		store.apply(plan.specs, `reject change ${n}`);
		return doneRead(engine, `Rejected change ${n}. Your wording stays.`, before);
	}
	if ((m = t.match(/^make (?:it|this|my answer|the answer|the whole answer) (?:into )?(?:an? )?(.+?)[ -]?words?(?: exam)?(?: answer)?$/i)) || (m = t.match(/^(?:re-?plan|plan) (?:the )?cuts(?: again)?$/i))) {
		requireCap(engine.mode, "content_proposals", "Shortening your answer");
		const again = !m[1];
		const limit = again ? cutPlanOf(store)?.payload.limit ?? NaN : numberOf(m[1]);
		if (!Number.isFinite(limit) || limit < 1) return bad(again ? "There is no cut plan to repeat. Say “make it a 150-word exam answer”." : `I could not read “${m[1]}” as a number of words.`, "unparseable");
		const plan = planCutOps(store, limit);
		if ("refuse" in plan) return refused(plan);
		const before = snapshot(store);
		const change = store.apply(plan.specs, `propose cuts for ${limit} words`);
		const p = plan.payload;
		let say = `This is a suggestion, not a rewrite. The answer has ${plan.total} words and the limit is ${limit}. ${p.cuts.length ? `I propose ${p.cuts.length} cut${p.cuts.length === 1 ? "" : "s"}: whole sentences or list items only, nothing rewritten, and nothing is removed until you approve each one.` : "There is nothing I may propose to cut."} ${cutSpeech(store)}`;
		if (!p.reachable) say += ` Even with all of them the answer would be over ${limit}: headings, list lead-ins and sentences you kept are never cut.`;
		say += ` The rule is shown on screen: the least informative whole sentences go first. Say “approve cut 1” or “keep cut 1” for each; there is no approve-all.`;
		notes.set(store, readChanged(before.doc, docOf(store)) || "Nothing in the answer changed: the cuts are only proposals.");
		return ok(say.trim(), change, "command", "assertive");
	}
	if (m = t.match(/^(approve|keep|read) (?:the )?cut (\w+)$/i)) {
		const verb = m[1].toLowerCase();
		requireCap(engine.mode, "content_proposals", "Cuts to your answer");
		const n = /^\d+$/.test(m[2]) ? parseInt(m[2], 10) : toInt(m[2]);
		const plan = cutPlanOf(store);
		if (verb === "read") {
			const c = plan?.payload.cuts.find((x) => x.n === n);
			if (!plan || !c) return bad(`There is no cut ${m[2]}.`, "ambiguous_reference");
			const w = cutNotes(docOf(store), plan.payload.cuts).bySid[c.sid] ?? [];
			return ok(`Cut ${n}, ${c.status}: ${c.words} words, in ${sentenceNo(docOf(store), c.sid)}. You would drop the claim ${q(c.text)}.${w.map((x) => ` Warning: ${x}`).join("")}`);
		}
		snapshot(store);
		const r = planCutDecision(store, n, verb === "approve" ? "approve" : "keep");
		if ("refuse" in r) return refused(r);
		const wasText = plan?.payload.cuts.find((x) => x.n === n)?.text ?? "";
		store.apply(r.specs, `${verb} cut ${n}`);
		const open = cutPlanOf(store).payload.cuts.filter((c) => c.status === "proposed").length;
		const head = verb === "approve" ? `Approved cut ${n}: removed ${q(wasText)}. Undo brings it back.` : `Kept: cut ${n} is not made; that sentence is protected if you plan the cuts again.`;
		notes.set(store, verb === "approve" ? `Removed ${q(wasText)}.` : `Kept ${q(wasText)}.`);
		return ok(`${head} ${limitLine(store)} ${open ? `${open} cut${open === 1 ? "" : "s"} still waiting.` : "All cuts are decided."}`.trim(), store.lastChange);
	}
	if (/^(?:approve|accept) (?:all|every|each|the) (?:the )?(?:cuts?|changes?)$/i.test(t)) return bad("There is no approve-all: each cut and each change needs its own decision, so that nothing is removed or changed without you saying so.", "unparseable");
	if (/^(?:check my answer|check the answer|check|check my writing)$/i.test(t)) return checkReport(engine);
	if (m = t.match(/^export(?: (?:it|this|the|my answer))?(?: as)?(?: an?)?(?: the)? (markdown|md|html|web ?page|page|docx|word|pdf)$/i)) {
		if (!doc.blocks.length) return bad("Dictate the answer first.");
		if (/docx|word|pdf/i.test(m[1])) return ok("Word and PDF files are made by the Export buttons, through the export service (it must be running; the other formats work without it). This command made no file.");
		const md = /markdown|md/i.test(m[1]);
		return ok(`The ${md ? "Markdown" : "HTML"} file is ready: your answer only, ${countWords(doc)} words, with no held changes, diffs, cut plan or checks. Use the Export ${md ? "Markdown" : "HTML"} button to download it. LaTeX, Word and PDF are in the Export panel.`);
	}
	const lv = t.match(/ (slowly|in detail|detailed|structurally|briefly)$/i);
	const level = lv && /struct/i.test(lv[1]) ? "structural" : "detailed";
	const said = lv ? t.slice(0, lv.index) : t;
	const here = (b) => void (store.lastTouched = blockNodes(store).find((x) => x.payload.key === b.key)?.id ?? store.lastTouched);
	if (m = said.match(/^read(?: back)?(?: (?:my |the )?(answer|everything|all|document|whole answer))?$/i)) {
		if (!doc.blocks.length) return bad("The document is empty.");
		return ok(doc.blocks.map((b) => describeBlock(b, doc, level)).join(" "));
	}
	if (m = said.match(/^(?:read|go to) (?:the )?(sentence|paragraph|heading|list item|item|list)(?: (\w+))?$/i)) {
		const unit = m[1].toLowerCase();
		if (!doc.blocks.length) return bad("Dictate the answer first.");
		const us = unitsOf(doc);
		if (unit === "list") {
			const lists = doc.blocks.filter((b) => b.kind === "list");
			if (lists.length !== 1) return void 0;
			here(lists[0]);
			return ok(describeBlock(lists[0], doc, level));
		}
		const n = m[2] ? /^\d+$/.test(m[2]) ? parseInt(m[2], 10) : toInt(m[2]) : NaN;
		if (!Number.isFinite(n)) return bad(`Say which ${unit}, for example “read ${unit} 2”.`, "ambiguous_reference");
		if (unit === "paragraph") {
			const b = doc.blocks.find((x, i) => x.kind === "paragraph" && us.find((u) => u.block === i)?.para === n);
			if (!b) return bad(`There is no paragraph ${n}: the answer has ${doc.blocks.filter((x) => x.kind === "paragraph").length}.`, "ambiguous_reference");
			here(b);
			return ok(describeBlock(b, doc, level));
		}
		const kind = unit === "heading" ? "heading" : unit === "sentence" ? "sentence" : "item";
		const u = us.find((x) => x.kind === kind && x.n === n);
		if (!u) return bad(`There is no ${unit} ${n}: the answer has ${us.filter((x) => x.kind === kind).length}.`, "ambiguous_reference");
		here(doc.blocks[u.block]);
		const prov = provenance(u);
		return ok(`${unitName(u)}: ${u.s.text}${prov ? ` ${prov}` : ""}`);
	}
	const cmd = parseDocCommand(t);
	if (!cmd && (m = t.match(/^delete (.+)$/i)) && !/^(everything|all|the whole answer)$/i.test(m[1])) {
		const node = engine.resolve(m[1]);
		const name = node && isBlockNode(node) ? node.spoken_names[0] : void 0;
		if (name) return bad(`${q(m[1])} is ${name}. To delete it, say “delete ${name}”, so that your words name it. Nothing was deleted.`, "ambiguous_reference");
	}
	if (cmd) {
		if (!doc.blocks.length) return bad("Dictate the answer first.");
		const entry = lastEntry(store);
		const res = applyEdit(doc, cmd, entry.seq);
		if ("refuse" in res) return bad(res.refuse, res.code);
		const run = () => {
			const fresh = docOf(store);
			const last = Math.max(0, ...blockNodes(store)[0]?.source.utterances.map((r) => r.id) ?? [0]);
			if (entry.seq <= last) return bad("The answer changed since you asked. Say the command again.", "stale_base");
			const r2 = applyEdit(fresh, cmd, entry.seq);
			if ("refuse" in r2) return bad(r2.refuse, r2.code);
			const before = snapshot(store);
			store.apply(planEdit(store, r2.doc, entry, r2.label), r2.label);
			recordEdit(store, entry.seq, fresh, r2.doc);
			return doneRead(engine, cmd.k === "delete" ? `Deleted ${r2.removed} sentence${r2.removed === 1 ? "" : "s"}. Undo brings ${r2.removed === 1 ? "it" : "them"} back.` : cmd.k === "restore" ? "Restored." : "Done.", before, can(engine.mode, "consistency_feedback") ? "" : NOTATION_NOTE(engine.mode));
		};
		if (cmd.k === "delete" && res.removed > 1) {
			engine.pendingConfirm = {
				say: `This deletes ${res.removed} sentences or items. Say yes to confirm.`,
				run
			};
			return ok(engine.pendingConfirm.say, void 0, "confirm", "assertive");
		}
		return run();
	}
	if (/^(?:read|polish|approve|reject|make)\b/i.test(t) && !doc.blocks.length) return bad("Dictate the answer first.");
}
function heldNow(store) {
	const ps = proposalsOf(store).map((p) => `change ${p.payload.n} is ${p.payload.status}`);
	const cuts = cutPlanOf(store)?.payload.cuts.map((c) => `cut ${c.n} is ${c.status}`) ?? [];
	const all = [...ps, ...cuts];
	return all.length ? `Now: ${all.join(", ")}.` : "There are no held changes or cuts now.";
}
function staleNote(store, p) {
	const u = unitsOf(docOf(store)).find((x) => x.s.id === p.sid);
	return !u || u.s.text !== p.before ? ` This change is stale: the sentence was edited since, so it cannot be applied.` : "";
}
function writingAfterDictation(change, engine) {
	const store = engine.store;
	const rep = reports.get(store);
	if (!rep) return void 0;
	const mode = engine.mode;
	const parts = [];
	const addedUnits = unitsOf(docOf(store)).filter((u) => rep.added.includes(u.s.id));
	const n = addedUnits.filter((u) => u.kind === "sentence").length;
	const items = addedUnits.filter((u) => u.kind === "item").length;
	parts.push(`Saved ${n} sentence${n === 1 ? "" : "s"}${rep.headings ? `, ${rep.headings} heading${rep.headings === 1 ? "" : "s"}` : ""}${items ? `, and ${items} list item${items === 1 ? "" : "s"}` : ""}. Headings and list numbers come only from the words you said.`);
	for (const c of rep.corrections) parts.push(`Applied your self-correction (${q(c.marker)}): you said ${q(c.said)}, then corrected it, so the text keeps only the later wording. The struck words stay visible in the provenance.`);
	if (rep.amber.length) parts.push(`${rep.amber.length} sentence${rep.amber.length === 1 ? " was" : "s were"} kept exactly as typed (amber, in the review queue): a possible self-correction was not applied because SCRIBE could not tell with certainty which words it replaces. Nothing was guessed.`);
	parts.push(can(mode, "consistency_feedback") ? NO_FACTS : NOTATION_NOTE(mode));
	notes.set(store, parts[0]);
	return ok(parts.join(" "), change, "dictation", rep.amber.length ? "assertive" : "polite");
}
const writingDiff = (before, after) => ({
	say: readChanged(docFromNodes(before), docFromNodes(after)),
	covers: [...before, ...after].filter(isBlockNode).map((n) => n.id)
});
const writingModule = {
	id: "writing",
	compile: compileWriting,
	validatorPrefix: ["writing."],
	validator: validateWriting,
	describe: describeWriting,
	command: writingCommand,
	grounding: WRITING_GROUNDING,
	onModeChange: recompileForMode,
	afterDictation: writingAfterDictation,
	diff: writingDiff
};

// backend/compiler/nodes.ts
const SINGLE = /^(?:text\.prose|physics\.|diagram\.fbd|data\.|music\.(?:piece|grid|staff)|code\.(?:algorithm|pseudocode|python|flowchart)|writing\.cutplan)/;
function baseKey(n) {
	const p = n.payload;
	if (SINGLE.test(n.type)) return n.type;
	if (n.type.startsWith("writing.")) return `${n.type}|${n.type === "writing.proposal" ? p.n : p.key}`;
	const first = n.source.utterances[0];
	return `${n.type}|${first ? `${first.id}:${first.span[0]}` : ""}`;
}
function keysOf(nodes) {
	const out = /* @__PURE__ */ new Map();
	const seen = /* @__PURE__ */ new Map();
	for (const n of nodes) {
		const b = baseKey(n);
		const k = (seen.get(b) ?? 0) + 1;
		seen.set(b, k);
		out.set(n.id, k === 1 ? b : `${b}#${k}`);
	}
	return out;
}
function where(w, keys) {
	const at = w.indexOf("/");
	const key = keys.get(at < 0 ? w : w.slice(0, at));
	return key ? {
		key,
		...at < 0 ? {} : { part: w.slice(at + 1) }
	} : { text: w };
}
const outCheck = (c, keys) => ({
	checker: c.checker,
	verdict: c.verdict,
	detail: c.detail,
	...c.question ? { question: c.question } : {},
	...c.where ? { where: c.where.map((w) => where(w, keys)) } : {}
});
function outNodes(store) {
	const nodes = store.all();
	const keys = keysOf(nodes);
	const ref = (id) => keys.get(id) ?? "(gone)";
	return nodes.map((n) => JSON.parse(JSON.stringify({
		key: ref(n.id),
		type: n.type,
		parent: n.parent === null ? null : ref(n.parent),
		role: n.role,
		spoken_names: n.spoken_names,
		payload: n.payload,
		claims: n.claims,
		derived_from: n.derived_from.map(ref),
		source: n.source,
		validation: {
			status: n.validation.status,
			checks: n.validation.checks.map((c) => outCheck(c, keys))
		},
		amber: n.amber || void 0,
		aiTouched: n.aiTouched || void 0,
		lang: n.lang,
		confidence: n.confidence
	})));
}

// backend/compiler/objects.ts
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const line = (s) => s.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").trim();
function cut(s, n) {
	if (s.length <= n) return s;
	const end = /[\uD800-\uDBFF]/.test(s[n - 2]) ? n - 2 : n - 1;
	return `${s.slice(0, end)}…`;
}
const paragraph = (text) => ({
	kind: "paragraph",
	payload: { text }
});
const list = (items, ordered, more = {}) => items.length <= 200 && items.every((i) => i.length <= 2e3) ? {
	kind: "list",
	payload: {
		ordered,
		items
	},
	...more
} : {
	...paragraph(items.join("\n")),
	...more
};
const equation = (latex, plain, variables) => latex.length <= 5e3 ? {
	kind: "equation",
	payload: {
		latex,
		...variables?.length ? { variables } : {}
	}
} : paragraph(plain);
const diagram = (labels, description) => ({
	kind: "diagram",
	payload: { labels: labels.slice(0, 100).map((x) => cut(line(x), 300)) },
	description
});
const tiny = (x) => Math.abs(x) < 1e-12 ? 0 : x;
function mathsShown(p) {
	switch (p.kind) {
		case "raw": return paragraph(p.text);
		case "problem":
		case "equation": return equation(toLatex(p.expr), toPlain(p.expr));
		case "step": return p.lhs ? equation(`${toLatex(p.lhs)} = ${toLatex(p.rhs)}`, `${toPlain(p.lhs)} = ${toPlain(p.rhs)}`) : equation(`= ${toLatex(p.rhs)}`, `= ${toPlain(p.rhs)}`);
		case "parts": {
			const du = p.du && (p.du.k === "num" && p.du.v === 1 ? "" : toLatex(p.du));
			return equation(`u = ${toLatex(p.u)}, \\quad dv = ${toLatex(p.dv)}\\,dx${p.du && p.v ? ` \\quad\\quad du = ${du}\\,dx, \\quad v = ${toLatex(p.v)}` : ""}`, `u = ${toPlain(p.u)}, dv = ${toPlain(p.dv)} dx${p.du && p.v ? `, du = ${toPlain(p.du)} dx, v = ${toPlain(p.v)}` : ""}`);
		}
	}
}
function show(n, all, words) {
	const p = n.payload;
	if (p.pending) return paragraph(n.source.utterances.map((r) => words.find((w) => w.seq === r.id).text.slice(...r.span)).join(" "));
	const of = (type) => all.find((x) => x.type === type)?.payload;
	switch (n.type) {
		case TYPES$3.prose: return list(n.payload.sentences.map((s) => s.src && s.src !== s.text ? `${s.text} (${s.src})` : s.text), true);
		case TYPES$3.equations: {
			const lines = n.payload.lines.map((l) => l.expr);
			const rows = (of(TYPES$3.table)?.rows ?? []).slice(0, 50);
			const short = (s) => cut(line(s), 300);
			if (!lines.length) return paragraph("");
			return equation(lines.length === 1 ? toLatex(lines[0]) : `\\begin{aligned} ${lines.map((e) => e.k === "eq" ? `${toLatex(e.lhs)} &= ${toLatex(e.rhs)}` : toLatex(e)).join(" \\\\ ")} \\end{aligned}`, lines.map(toPlain).join("\n"), rows.map((r) => ({
				symbol: short(r.sym),
				meaning: short(r.meaning),
				unit: short(r.unit)
			})));
		}
		case TYPES$3.fbd: {
			const scene = n.payload;
			return diagram(scene.arrows.map((a) => a.label), describeFbd(scene, of(TYPES$3.forces)?.forces ?? []));
		}
		case TYPES$3.graph: {
			const g = n.payload;
			return {
				kind: "graph",
				payload: {
					x_label: "t (s)",
					y_label: "v (m/s)",
					points: g.points.slice(0, 1e3).map((q) => ({
						x: tiny(q.t),
						y: tiny(q.v)
					}))
				},
				description: graphText(g)
			};
		}
		case TYPES$3.table: return list(n.payload.rows.map((r) => `${r.sym}: ${r.meaning}; unit ${r.unit}; dimension ${r.dim}${r.value ? `; value ${r.value}` : ""}; from ${r.source}`), false);
		case TYPES$3.oral: {
			const o = n.payload;
			return paragraph([`Oral defence (Experimental): ${o.question}`, ...o.answer ? [o.answer] : []].join("\n"));
		}
		case TYPES$1.piece: {
			const m = n.payload;
			return {
				kind: "music",
				payload: {
					notation: "sargam",
					text: m.events.map(swaraLabel).join(" ")
				},
				title: m.title,
				description: `Raga: ${RAGAS[m.raga]?.name ?? m.raga}. Tala: ${TALAS[m.tala]?.name ?? m.tala}.`
			};
		}
		case TYPES$1.grid: return {
			kind: "music",
			payload: {
				notation: "swara grid",
				text: describeGrid(n.payload, "detailed")
			}
		};
		case TYPES$1.staff: return {
			kind: "music",
			payload: {
				notation: "western staff",
				text: describeStaff(n.payload, "detailed")
			}
		};
		case TYPES$2.algorithm: {
			const a = n.payload;
			const said = [
				a.headerWords,
				...allStmts(a.body).map((s) => s.k === "raw" ? s.text : s.words),
				...a.tests.map((t) => t.words)
			];
			return list(said.filter((x) => x.trim()), true, { title: cap(a.title) });
		}
		case TYPES$2.pseudocode: return {
			kind: "code",
			payload: {
				language: "pseudocode",
				code: n.payload.lines.map((l) => l.text).join("\n")
			}
		};
		case TYPES$2.python: return {
			kind: "code",
			payload: {
				language: "python",
				code: n.payload.lines.map((l) => l.text).join("\n")
			}
		};
		case TYPES$2.flowchart: {
			const { scene } = n.payload;
			return diagram(scene.nodes.map((x) => x.text), describeScene(scene, "detailed"));
		}
	}
	if (n.type.startsWith("writing.")) {
		const b = n.payload;
		if (b.kind === "heading") return b.s.text.length <= 300 ? {
			kind: "heading",
			payload: {
				text: b.s.text,
				level: 2
			}
		} : paragraph(b.s.text);
		if (b.kind === "paragraph") return paragraph(b.sentences.map((s) => s.text).join(" "));
		const items = b.items.map((i) => i.text);
		const lead = line(b.lead.text);
		return lead.length <= 200 ? list(items, true, { title: lead }) : paragraph([b.lead.text, ...items].join("\n"));
	}
	if (p.kind === "raw") return paragraph(p.text);
	return mathsShown(n.payload);
}
function stateOf(status, checks, amber) {
	if (status === "conflict" || status === "invalid") return "inconsistent";
	if (amber || checks.some((c) => c.question || c.checker.startsWith("dag.") || c.checker === "parser@1" && c.verdict === "unchecked")) return "needs-review";
	return status === "verified" || status === "consistent" ? "consistent" : "not-validated";
}
var Fault = class extends Error {
	from;
	constructor(from) {
		super();
		this.from = from;
	}
};
function finite(x) {
	if (typeof x === "number") return Number.isFinite(x);
	return !x || typeof x !== "object" || Object.values(x).every(finite);
}
const isObject = (n) => n.parent === null && n.type !== TYPES.proposal && n.type !== TYPES.cutplan;
const LEVELS = [
	"brief",
	"detailed",
	"structural"
];
function result(input, run) {
	const { engine } = run;
	const { store } = engine;
	const nodes = store.all();
	const keys = keysOf(nodes);
	const out = new Map(outNodes(store).map((n) => [n.key, n]));
	const makers = /* @__PURE__ */ new Map();
	for (const o of store.ops()) if (o.kind === "insert") makers.set(o.target, o.actor);
	const top = (id) => {
		let n = store.get(id);
		while (n?.parent) n = store.get(n.parent);
		return n ? keys.get(n.id) : "(gone)";
	};
	const above = (n) => {
		const seen = /* @__PURE__ */ new Set();
		const queue = [n, ...nodes.filter((c) => c.parent === n.id)].flatMap((x) => x.derived_from);
		while (queue.length) {
			const id = queue.shift();
			if (seen.has(id)) continue;
			seen.add(id);
			queue.push(...store.get(id)?.derived_from ?? []);
		}
		return [...new Set([...seen].map(top).filter((k) => k !== keys.get(n.id)))];
	};
	const objects = nodes.filter(isObject).map((n) => {
		try {
			if (!finite(n.payload)) throw new Error("not a number that can be stored");
			return object(n);
		} catch {
			throw new Fault(n.source.utterances.map((r) => r.id));
		}
	});
	function object(n) {
		const key = keys.get(n.id);
		const s = show(n, nodes, input.words);
		const ai = !!n.aiTouched;
		const verdict = ai && (n.validation.status === "verified" || n.source.transform === "T4") ? "unchecked" : n.validation.status;
		const { source: _s, spoken_names: _n, validation, ...rest } = out.get(key);
		return {
			key,
			kind: s.kind,
			title: cut(line(s.title ?? cap(n.spoken_names[0] ?? "")), 200),
			description: cut(s.description ?? "", 2e3),
			payload: s.payload,
			spoken_names: n.spoken_names.slice(0, 10).map((x) => cut(line(x), 100)),
			source: n.source.utterances,
			transform: n.source.transform,
			actor: ai ? "ai_proposal" : makers.get(n.id) === "system" ? "system" : "student",
			state: stateOf(verdict, n.validation.checks, n.amber),
			verdict,
			checks: validation.checks,
			air: {
				key,
				depends: above(n),
				names: n.spoken_names.slice(0, 10).map((x) => cut(line(x), 100)),
				speech: Object.fromEntries(LEVELS.map((l) => [l, engine.describe(n, l, false)]).filter(([, t]) => t.length <= 8e3)),
				node: {
					...rest,
					validation: { status: validation.status }
				},
				children: nodes.filter((c) => c.parent === n.id).map((c) => out.get(keys.get(c.id)))
			}
		};
	}
	const unread = run.words.filter((w) => w.read_as === "dictation" && w.state === "unread").map((w) => {
		const { text } = input.words.find((x) => x.seq === w.seq);
		const key = `unread|${w.seq}`;
		return {
			key,
			kind: "paragraph",
			title: "Unread words",
			description: "",
			payload: { text },
			spoken_names: ["the unread text"],
			source: [{
				id: w.seq,
				span: [0, text.length]
			}],
			transform: "T0",
			actor: "student",
			state: "needs-review",
			verdict: "unchecked",
			checks: [{
				checker: "parser@1",
				verdict: "unchecked",
				detail: cut(`Kept exactly as given, and not read. ${w.say}`, 2e3)
			}],
			air: {
				key,
				depends: [],
				names: ["the unread text"],
				speech: {},
				node: {
					key,
					type: "text.unread"
				},
				children: []
			}
		};
	});
	const extra = nodes.filter((n) => n.parent === null && !isObject(n)).map((n) => out.get(keys.get(n.id)));
	return {
		words: run.words,
		objects: [...objects, ...unread],
		extra,
		questions: questions(engine, keys, top),
		changes: run.subject === "humanities" ? changes(run, keys) : []
	};
}
function differ(asts) {
	const names = [...new Set(asts.flatMap((a) => [...freeSymbols(a)]))].filter((s) => s !== "e" && s !== "pi").sort();
	for (const start of [
		2,
		3,
		5,
		7
	]) {
		const env = Object.fromEntries(names.map((s, i) => [s, start + i]));
		try {
			const v = asts.map((a) => evaluate(a.k === "eq" ? a.rhs : a, {
				...env,
				e: Math.E,
				pi: Math.PI
			}));
			if (!v.every(Number.isFinite) || v.every((x) => Math.abs(x - v[0]) < 1e-9 * Math.max(1, Math.abs(v[0])))) continue;
			return `${names.length ? `With ${names.map((s) => `${s} = ${env[s]}`).join(", ")}, t` : "T"}hey come to ${v.map((x) => String(+x.toPrecision(6))).join(" and ")}.`;
		} catch {}
	}
}
function questions(engine, keys, top) {
	const out = [];
	for (const n of engine.store.all().filter((x) => x.type !== TYPES.proposal && x.type !== TYPES.cutplan)) for (const c of n.validation.checks) {
		if (!c.question) continue;
		const pending = n.payload.pending;
		if (c.checker.startsWith("ambiguity") && pending) out.push({
			key: top(n.id),
			kind: "reading",
			text: c.question,
			why: differ(pending.readings.map((r) => r.ast)) ?? "They are different expressions.",
			readings: pending.readings.map((r, i) => ({
				number: i + 1,
				label: r.label,
				latex: cut(toLatex(r.ast), 5e3),
				speech: cut(speak(r.ast, "detailed"), 2e3)
			}))
		});
		else out.push({
			key: top(n.id),
			kind: "conflict",
			text: c.question,
			why: c.detail,
			readings: [],
			where: outCheck(c, keys).where ?? []
		});
	}
	return out;
}
function changes(run, keys) {
	const { store } = run.engine;
	const doc = docOf(store);
	const units = unitsOf(doc);
	const unit = (sid) => units.find((x) => x.s.id === sid);
	const text = (sid) => unit(sid)?.s.text;
	const at = (sid) => {
		const u = unit(sid);
		if (!u) return { name: "a sentence that is gone" };
		const node = store.all().find((n) => n.type.startsWith("writing.") && n.payload.key === doc.blocks[u.block].key);
		return {
			key: node && keys.get(node.id),
			name: u.kind === "item" ? `list item ${u.n}` : `${u.kind} ${u.n}`
		};
	};
	const out = [];
	for (const h of run.held) {
		const now = text(h.sid);
		if (now === h.after && unit(h.sid)?.s.ai === "polish") continue;
		const status = h.rejected ? "rejected" : now === h.before ? "held" : "stale";
		const say = (d) => ({
			text: `${d} the polish of ${at(h.sid).name}`,
			about: `polish|${d}|${h.sid}`
		});
		out.push({
			id: `polish-${h.sid}`,
			...at(h.sid),
			class: "T2",
			status,
			before: h.before,
			after: h.after,
			by: SIMULATED_LABEL,
			reasons: ["An edit from a closed list of meaning-preserving changes, held because the Semantic Lock was on."],
			decide: status === "held" ? {
				accept: say("accept"),
				reject: say("reject")
			} : {}
		});
	}
	for (const n of store.all()) {
		if (n.type === TYPES.proposal) {
			const p = n.payload;
			if (p.status === "approved") continue;
			const status = p.status === "held" && text(p.sid) !== p.before ? "stale" : p.status;
			const decide = {
				accept: {
					text: `approve change ${p.n}`,
					about: null
				},
				reject: {
					text: `reject change ${p.n}`,
					about: null
				}
			};
			out.push({
				id: `change-${p.n}`,
				...at(p.sid),
				class: "T3",
				status,
				before: p.before,
				after: p.after,
				by: p.by,
				reasons: p.reason,
				decide: status === "held" ? decide : {}
			});
		}
		if (n.type === TYPES.cutplan) {
			const p = n.payload;
			const notes = cutNotes(doc, p.cuts);
			const size = `${countWords(doc)} words now; the limit is ${p.limit}.`;
			for (const c of p.cuts) {
				const status = c.status === "proposed" ? "held" : c.status === "approved" ? "accepted" : "rejected";
				const decide = {
					accept: {
						text: `approve cut ${c.n}`,
						about: null
					},
					reject: {
						text: `keep cut ${c.n}`,
						about: null
					}
				};
				out.push({
					id: `cut-${c.n}`,
					...at(c.sid),
					class: "T3",
					status,
					before: c.text,
					after: "",
					by: p.rule,
					reasons: [...notes.bySid[c.sid] ?? [], size],
					decide: status === "held" ? decide : {}
				});
			}
		}
	}
	for (const u of units) {
		if (!u.s.ai) continue;
		const polish = u.s.ai === "polish";
		out.push({
			id: `applied-${u.s.id}`,
			...at(u.s.id),
			class: polish ? "T2" : "T3",
			status: polish ? "applied" : "accepted",
			before: u.s.aiBase ?? u.s.original,
			after: u.s.text,
			by: SIMULATED_LABEL,
			reasons: [],
			decide: { restore: {
				text: `restore the original of ${at(u.s.id).name}`,
				about: null
			} }
		});
	}
	return out;
}

// backend/compiler/examRun.ts
const EXAM_MODULES = {
	maths: mathsModule,
	physics: physicsModule,
	music: musicModule,
	code: codeModule,
	writing: writingModule
};
const SUBJECT = {
	maths: "mathematics",
	physics: "physics",
	music: "music",
	code: "computer-science",
	writing: "humanities"
};
function lockedEngine(module, mode, lock) {
	const e = new Engine();
	e.setSubject(module);
	e.setMode(mode);
	e.lock(lock);
	return e;
}
function shown(engine, subject, words) {
	const { store } = engine;
	const run = {
		engine,
		subject,
		words: [],
		held: []
	};
	const input = {
		subject,
		words: words.map((w) => ({
			seq: w.seq,
			text: w.text,
			kind: "dictation",
			use: true
		}))
	};
	const held = new Set(store.all().filter((n) => store.withheld(n.id)).map((n) => n.id));
	let objects;
	if (!held.size) try {
		objects = result(input, run).objects.map((o) => ({
			key: o.key,
			kind: o.kind,
			title: o.title,
			description: o.description,
			payload: o.payload,
			spoken_names: o.spoken_names,
			source: o.source,
			transform: o.transform,
			actor: o.actor,
			unread: o.checks.some((c) => c.checker.startsWith("parser@")),
			question: o.checks.find((c) => c.question && c.checker.startsWith("ambiguity"))?.question ?? null,
			speech: o.air.speech
		}));
	} catch {
		objects = void 0;
	}
	objects ??= store.all().filter((n) => n.parent === null && !held.has(n.id)).map((n) => ({
		key: n.id,
		kind: "paragraph",
		title: "",
		description: "",
		payload: { text: engine.describe(n, "detailed", false) },
		spoken_names: n.spoken_names,
		source: n.source.utterances,
		transform: n.source.transform,
		actor: "student",
		unread: false,
		question: null,
		speech: {}
	}));
	const q = engine.pendingQuestionNode();
	return {
		objects,
		withheld: held.size,
		expects: engine.pendingConfirm ? {
			kind: "confirm",
			say: engine.pendingConfirm.say
		} : q ? {
			kind: "question",
			say: q.validation.checks.find((c) => c.question)?.question ?? ""
		} : null,
		can_undo: store.canUndo(),
		can_redo: store.canRedo()
	};
}

// web/src/core/exam/signed/server.ts
function unb64url(text) {
	if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new Error("not base64url");
	const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
	return out;
}
async function checkSignature(publicKey, purpose, message, signature) {
	const subtle = globalThis.crypto?.subtle;
	if (!subtle) return "unsupported";
	let sig;
	let raw;
	try {
		sig = unb64url(signature);
		raw = unb64url(publicKey);
	} catch {
		return false;
	}
	let key;
	try {
		key = await subtle.importKey("raw", raw, { name: "Ed25519" }, false, ["verify"]);
	} catch {
		return "unsupported";
	}
	try {
		return await subtle.verify("Ed25519", key, sig, new TextEncoder().encode(`${purpose}\n${message}`));
	} catch {
		return false;
	}
}

// backend/compiler/examDoors.ts
const close = (o, names) => {
	for (const k of names) try {
		Object.defineProperty(o, k, {
			value: void 0,
			writable: false,
			configurable: false
		});
	} catch {}
};
function serve(hash, answer) {
	const { stdin, stdout } = process;
	const exit = process.exit.bind(process);
	close(globalThis, [
		"fetch",
		"WebSocket",
		"EventSource",
		"Worker",
		"WebAssembly",
		"navigator",
		"localStorage",
		"sessionStorage",
		"BroadcastChannel",
		"MessageChannel"
	]);
	close(process, [
		"getBuiltinModule",
		"binding",
		"_linkedBinding",
		"dlopen",
		"env",
		"kill",
		"chdir",
		"report",
		"mainModule"
	]);
	let text = "";
	stdin.setEncoding("utf8");
	stdin.on("data", (d) => {
		text += d;
	});
	stdin.on("end", async () => {
		let out;
		try {
			out = JSON.stringify({
				engine: hash,
				result: await answer(JSON.parse(text))
			});
		} catch {
			return exit(3);
		}
		stdout.write(out, () => exit(0));
	});
}

// backend/compiler/exam.ts
function content(o) {
	const { ts: _t, prevHash: _p, hash: _h, ...rest } = o;
	return rest;
}
function answer(a) {
	Date.now = () => 0;
	const engine = lockedEngine(EXAM_MODULES[a.module], a.mode, {
		closed: () => void 0,
		late: () => void 0,
		refused: () => void 0
	});
	const { store } = engine;
	for (const w of a.words) {
		if (!w.worked) store.ledger.append(w.text, {
			kind: w.kind,
			layer: w.layer,
			source: w.source
		});
		else engine.handle(w.text, {
			asCommand: w.kind === "command",
			layer: w.layer,
			source: w.source
		});
		const e = store.ledger.get(w.seq);
		if (store.ledger.all().length !== w.seq || e?.kind !== w.kind || e.text !== w.text) throw new Error("the words do not read as they did");
	}
	let out = {};
	if (a.next) {
		const n = a.words.length + 1;
		const r = engine.handle(a.next.text, {
			asCommand: a.next.command,
			layer: a.next.layer,
			source: a.next.source
		});
		const e = store.ledger.get(n);
		if (store.ledger.all().length !== n || e?.text !== a.next.text) throw new Error("the words were not recorded");
		out = {
			kind: e.kind,
			ok: r.ok,
			say: r.say.slice(0, 4e3),
			result: r.kind,
			...r.code ? { code: r.code } : {}
		};
	}
	return {
		...out,
		ops: store.ops().map(content),
		withheld: store.all().filter((n) => store.withheld(n.id)).map((n) => n.id),
		shown: shown(engine, SUBJECT[a.module], store.ledger.all())
	};
}
async function script(env, publicKey) {
	const { record } = env;
	const questions = record.questions;
	const bundle = buildBundle({
		session: record.session,
		generatedAt: record.generatedAt,
		questions: questions.map(({ id, transcript, ops, withheld }) => ({
			id,
			transcript,
			ops,
			withheld
		}))
	});
	const problems = [...verifyBundle(bundle).problems];
	const heads = bundle.manifest.questions.map((q) => ({
		id: q.id,
		ledgerCount: q.ledger.count,
		ledgerHead: q.ledger.head,
		opCount: q.ops.count,
		opHead: q.ops.head
	}));
	if (canonical(heads) !== canonical(questions.map((q) => q.heads))) problems.push("The heads in the record are not the heads of its chains.");
	if (canonical(record.paper) !== canonical(bundle.paper)) problems.push("The paper in the record is not the one the exam was started with.");
	const digest = sha256(canonical(record));
	if (digest !== env.digest) problems.push("The digest does not match the record.");
	return {
		bundle,
		problems,
		digest,
		signature: await checkSignature(publicKey, "scribe-audit@1", env.digest, env.signature)
	};
}
serve("4a8706612a156766d129774cef9bc18d95f512b2a0ca256549f47eccf9cf9e5e", (req) => {
	if (req.op === "answer") return answer(req.answer);
	if (req.op === "script") return script(req.signed, String(req.publicKey));
	throw new Error("unknown request");
});

export {  };