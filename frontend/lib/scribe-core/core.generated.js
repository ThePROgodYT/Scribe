// GENERATED FILE. Do not edit by hand.
// Built from web/src/core by frontend/scripts/build-scribe-core.mjs (rolldown). Regenerate with: pnpm run build:core
// source-hash: 0ef5f7f1a1be340b2d94ab4d50e7abcc60911b946943f64b9e2341ab27208710
// sources: 10 files (math/*, edit.ts, physics/units.ts, scripts/scribe-core-entry.ts)
// tests/scribe-core.test.ts fails when this hash no longer matches the sources.
// ../web/src/core/math/ast.ts
const num = (v) => ({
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
/** Rebuild a node with each child transformed by f (ids are preserved). */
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
/** Assign pre-order local ids t1, t2, … (stable for a given structure). */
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

// ../web/src/core/math/lexer.ts
const GREEK = [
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
const NUMBER_WORDS = {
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
/** Lower-case, map Greek characters, apply phrase rules. Returns spaced text. */
function normalise(input) {
	let s = ` ${input} `;
	for (const [ch, name] of Object.entries(GREEK_CHARS)) s = s.split(ch).join(` ${name} `);
	s = s.toLowerCase();
	s = s.replace(/[“”"']/g, " ");
	s = s.replace(/[.,;:!?](?=\s|$)/g, " ");
	for (const [re, rep] of RULES) s = s.replace(re, rep);
	return s.replace(/\s+/g, " ").trim();
}
function tokenize(input) {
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
		else if (w in NUMBER_WORDS) out.push({
			t: "num",
			v: NUMBER_WORDS[w]
		});
		else if (GREEK.includes(w)) out.push({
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

// ../web/src/core/math/parser.ts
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
var Parser = class {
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
				left = pow(left, num(t.t === "sq" ? 2 : 3));
				continue;
			}
			if (t.t === "wsq" || t.t === "wcube") {
				if (BP.wpost <= minBp) break;
				this.next();
				left = pow(left, num(t.t === "wsq" ? 2 : 3));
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
			case "num": return num(t.v);
			case "id": return sym(t.name);
			case "half": return div(num(1), num(2));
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
	const p = new Parser(toks, vector);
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
/** Parse a single reading with standard precedence (top candidate). */
function parseMath(text) {
	return assignIdsSafe(parseWith(tokenize(text), []).ast);
}
/** All plausible readings, best first. Throws ParseError if none parse. */
function parseCandidates(text, maxPoints = 4) {
	const toks = tokenize(text);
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

// ../web/src/core/math/print.ts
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
function prec(n) {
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
const fmtNum = (v) => Number.isInteger(v) ? String(v) : String(+v.toFixed(6));
/** Unambiguous symbolic text; parseMath(toText(a)) gives back a (round-trip). */
function toText(n) {
	const w = (c, cond) => cond ? `(${toText(c)})` : toText(c);
	switch (n.k) {
		case "num": return fmtNum(n.v);
		case "sym": return n.name;
		case "add": return n.args.map((a, i) => {
			if (i === 0) return w(a, prec(a) <= 10);
			if (a.k === "neg") return ` - ${w(a.arg, prec(a.arg) <= 10)}`;
			return ` + ${w(a, prec(a) <= 10)}`;
		}).join("");
		case "mul": return n.args.map((a) => w(a, prec(a) <= 20)).join("*");
		case "neg": return `-${w(n.arg, prec(n.arg) <= 25)}`;
		case "div": return `${w(n.num, prec(n.num) < 100)}/${w(n.den, prec(n.den) < 100)}`;
		case "pow": return `${w(n.base, prec(n.base) < 100)}^${w(n.exp, prec(n.exp) < 100)}`;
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
		case "num": return fmtNum(n.v);
		case "sym": return GREEK_LATEX.has(n.name) ? `\\${n.name}` : n.name;
		case "add": return n.args.map((a, i) => {
			if (i === 0) return w(a, a.k === "eq");
			if (a.k === "neg") return ` - ${w(a.arg, prec(a.arg) <= 10)}`;
			return ` + ${w(a, prec(a) <= 10)}`;
		}).join("");
		case "mul": {
			let s = "";
			n.args.forEach((a, i) => {
				const part = w(a, prec(a) <= 10 || i > 0 && a.k === "neg");
				if (i === 0) s = part;
				else s += a.k === "num" ? ` \\cdot ${part}` : ` ${part}`;
			});
			return s;
		}
		case "neg": return `-${w(n.arg, prec(n.arg) <= 10)}`;
		case "div": return `\\frac{${toLatex(n.num)}}{${toLatex(n.den)}}`;
		case "pow": return `${n.base.k === "fn" && n.base.name !== "sqrt" ? paren(toLatex(n.base)) : w(n.base, prec(n.base) < 100)}^{${toLatex(n.exp)}}`;
		case "fn":
			if (n.name === "sqrt") return `\\sqrt{${toLatex(n.arg)}}`;
			return `\\${n.name}${prec(n.arg) >= 100 ? ` ${toLatex(n.arg)}` : paren(toLatex(n.arg))}`;
		case "int": return `\\int ${w(n.body, prec(n.body) <= 10)} \\, d${n.v}`;
		case "deriv": return `\\frac{d}{d${n.v}}${paren(toLatex(n.body))}`;
		case "eq": return `${toLatex(n.lhs)} = ${toLatex(n.rhs)}`;
	}
}
/** Compact human text for messages, e.g. "x e^x + 2e^x". */
function toPlain(n) {
	const w = (c, cond) => cond ? `(${toPlain(c)})` : toPlain(c);
	switch (n.k) {
		case "num": return fmtNum(n.v);
		case "sym": return GREEK_CHAR[n.name] ?? n.name;
		case "add": return n.args.map((a, i) => {
			if (i === 0) return w(a, a.k === "eq");
			if (a.k === "neg") return ` - ${w(a.arg, prec(a.arg) <= 10)}`;
			return ` + ${w(a, prec(a) <= 10)}`;
		}).join("");
		case "mul": {
			let s = "";
			n.args.forEach((a, i) => {
				const part = w(a, prec(a) <= 10 || i > 0 && a.k === "neg");
				if (i === 0) s = part;
				else s += n.args[i - 1].k === "num" && a.k !== "num" ? part : ` ${part}`;
			});
			return s;
		}
		case "neg": return `-${w(n.arg, prec(n.arg) <= 10)}`;
		case "div": return `${w(n.num, prec(n.num) <= 25)}/${w(n.den, prec(n.den) <= 25)}`;
		case "pow": return `${w(n.base, prec(n.base) < 100)}^${prec(n.exp) < 100 ? `(${toPlain(n.exp)})` : toPlain(n.exp)}`;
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
	return fmtNum(v);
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
	return prec(n) < 30;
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

// ../web/src/core/math/cas.ts
var Frac = class Frac {
	n;
	d;
	constructor(n, d = 1) {
		if (d === 0) throw new Error("division by zero");
		if (d < 0) {
			n = -n;
			d = -d;
		}
		const g = gcd(Math.abs(n), d) || 1;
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
function gcd(a, b) {
	while (b) [a, b] = [b, a % b];
	return a;
}
var Budget = class {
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
/** Canonical (expanded) polynomial form. */
function canon(n, budget = new Budget()) {
	budget.check();
	switch (n.k) {
		case "num": return constPoly(Frac.of(n.v));
		case "sym": return atomPoly(`s:${n.name}`, n);
		case "add": return n.args.reduce((acc, a) => polyAdd(acc, canon(a, budget)), /* @__PURE__ */ new Map());
		case "neg": return polyScale(canon(n.arg, budget), new Frac(-1));
		case "mul": return n.args.reduce((acc, a) => polyMul(acc, canon(a, budget), budget), constPoly(new Frac(1)));
		case "div": {
			const d = canon(n.den, budget);
			return polyMul(canon(n.num, budget), invert(d, n.den), budget);
		}
		case "pow": {
			if (n.base.k === "sym" && n.base.name === "e") {
				const ep = canon(n.exp, budget);
				const key = `exp:${polyKey(ep)}`;
				return atomPoly(key, pow(sym("e"), toAstPoly(ep)));
			}
			const ep = canon(n.exp, budget);
			const c = asConst(ep);
			const base = canon(n.base, budget);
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
			const a = canon(n.arg, budget);
			if (n.name === "sqrt") return canon(pow(n.arg, div(num(1), num(2))), budget);
			return atomPoly(`fn:${n.name}(${polyKey(a)})`, fn(n.name, toAstPoly(a)));
		}
		case "int": return atomPoly(`int:${polyKey(canon(n.body, budget))}:${n.v}`, integral(toAstPoly(canon(n.body, budget)), n.v));
		case "deriv": return canon(diff(n.body, n.v), budget);
		case "eq": throw new Error("cannot canonicalise an equation");
	}
}
function invert(p, orig) {
	const t = single(p);
	if (!t) return atomPoly(`inv:${polyKey(p)}`, div(num(1), orig));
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
	return c.isInt() ? num(c.n) : div(num(c.n), num(c.d));
}
function factorNode([a, e]) {
	const base = atoms.get(a);
	if (e.isOne()) return base;
	if (e.n < 0) {
		const pos = new Frac(-e.n, e.d);
		return div(num(1), pos.isOne() ? base : pow(base, fracNode(pos)));
	}
	return pow(base, fracNode(e));
}
function toAstPoly(p, mainVar = "x") {
	if (p.size === 0) return num(0);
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
	return toAstPoly(canon(n), mainVar);
}
const isConstWrt = (n, v) => !freeSymbols(n).has(v) || n.k === "sym" && n.name !== v;
function diff(n, v = "x") {
	switch (n.k) {
		case "num": return num(0);
		case "sym": return num(n.name === v ? 1 : 0);
		case "add": return add(...n.args.map((a) => diff(a, v)));
		case "neg": return neg(diff(n.arg, v));
		case "mul": return add(...n.args.map((_, i) => mul(...n.args.map((b, j) => i === j ? diff(b, v) : b))));
		case "div": return div(add(mul(diff(n.num, v), n.den), neg(mul(n.num, diff(n.den, v)))), pow(n.den, num(2)));
		case "pow":
			if (n.base.k === "sym" && n.base.name === "e") return mul(n, diff(n.exp, v));
			if (isConstWrt(n.exp, v)) return mul(n.exp, pow(n.base, add(n.exp, num(-1))), diff(n.base, v));
			return mul(n, add(mul(diff(n.exp, v), fn("ln", n.base)), div(mul(n.exp, diff(n.base, v)), n.base)));
		case "fn": {
			const u = n.arg;
			const du = diff(u, v);
			switch (n.name) {
				case "sin": return mul(fn("cos", u), du);
				case "cos": return neg(mul(fn("sin", u), du));
				case "tan": return div(du, pow(fn("cos", u), num(2)));
				case "ln": return div(du, u);
				case "log": return div(du, mul(u, fn("ln", num(10))));
				case "sqrt": return div(du, mul(num(2), fn("sqrt", u)));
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
/** Numeric probing at seeded random points. true = agree everywhere probed. */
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
/** Deterministic equivalence: symbolic canonical forms first, numeric probe second. */
function equivalent(a, b, budgetMs = 2e3) {
	try {
		if (a.k !== "eq" && b.k !== "eq") {
			const budget = new Budget(budgetMs);
			if (polyKey(canon(add(a, neg(b)), budget)) === "") return {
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

// ../web/src/core/math/ambiguity.ts
function restWords(terms) {
	return terms.map((t) => t.k === "neg" ? `minus ${speak(t.arg)}` : `plus ${speak(t)}`).join(" ");
}
function describe(kind, rec, greedy) {
	const rhs = rec.rhs;
	if (greedy && rhs.k === "add") return kind === "div" ? `divided by the whole of ${speak(rhs)}` : `to the power of the whole of ${speak(rhs)}`;
	return "";
}
/** Find the first choice point where two candidates differ. */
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

// ../web/src/core/physics/units.ts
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
	/** `unchecked`: no verdict (a unit is not known, or the expression has no value); otherwise a units error. */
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
/** SI unit text for a dimension vector, e.g. kg·m/s². */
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
/** Dimension vector text, e.g. "M L T⁻²"; "1" when dimensionless. */
function formatDim(d) {
	if (isDimless(d)) return "1";
	return [
		["M", d.M],
		["L", d.L],
		["T", d.T]
	].filter(([, k]) => Math.abs(k) > EPS).map(([s, k]) => s + sup(k)).join(" ");
}
/** A number written with minus signs and divisions only: 2, -(1/2), 1/(1/2). */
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
/** Dimension of an expression, or a DimensionError explaining why it has none. A zero, which fits any unit, gives DIMLESS. */
const dimOf = (n, env) => dimOrZero(n, env) ?? DIMLESS;
/** Both sides of an equation must have the same dimension vector. */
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

// ../web/src/core/edit.ts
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
const ORDINALS = [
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
const ORDINAL_RE = `${ORDINALS.join("|")}|\\d+(?:st|nd|rd|th)`;
const ordinalOf = (s) => {
	const i = ORDINALS.indexOf(s.toLowerCase());
	return i < 0 ? parseInt(s, 10) : i + 1;
};
const normaliseCommand = (t) => t.trim().replace(/[.?!]+$/, "");
/** Punctuation a keyboard may add does not change a one-word answer. */
const bareWords = (t) => t.toLowerCase().replace(/’/g, "'").replace(/[.,!?;:]+/g, " ").replace(/\s+/g, " ").trim();
/** "undo", "undo that", "undo the last three (changes)". The count is NaN when a number was meant but not understood. */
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
const PART = `(?:(${ORDINAL_RE})\\s+)?(denominator|numerator|exponent|power)`;
/** "change the denominator (of X) to Y" */
function parsePartEdit(t) {
	const m = t.match(new RegExp(`^(?:in (.+?),?\\s+)?change the ${PART}(?: of (.+?))? to (.+)$`, "i"));
	return m ? {
		ref: m[4] ?? m[1],
		role: m[3].toLowerCase(),
		nth: m[2] ? ordinalOf(m[2]) : void 0,
		text: m[5]
	} : void 0;
}
/** Every part of that kind, outermost first (pre-order), with its sub-node id. */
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
/** The one part meant; all of them when the words do not say which; undefined when there is none. */
function pickPart(expr, p) {
	const all = partsOf(expr, p.role);
	if (p.nth !== void 0) return all[p.nth - 1] ?? (all.length ? all : void 0);
	return all.length > 1 ? all : all[0];
}
/**
* Apply the edit. Undefined when the expression has no such part; `parts` when it has several and the words do
* not say which (nothing is guessed). Throws ParseError on unreadable maths.
*/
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

export { ACCEL, DIMLESS, FORCE, MASS, ParseError, add, analyse, applyPartEdit, assignIds, checkDimensions, dimOf, div, eq, equalAst, equivalent, evaluate, formatDim, formatUnit, freeSymbols, mapChildren, mul, neg, normaliseCommand, num, numericallyEqual, parseCandidates, parseMath, parsePartEdit, parseUndo, partsOf, simplify, speak, stripIds, sym, toLatex, toPlain, toText };