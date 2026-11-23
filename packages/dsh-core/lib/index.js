import { c as e } from "react-compiler-runtime";
import { Fragment as t, createElement as n, useEffect as r, useId as i, useRef as a, useState as o, useSyncExternalStore as s } from "react";
import { createPortal as c } from "react-dom";
import { Fragment as l, jsx as u, jsxs as d } from "react/jsx-runtime";
// src/constants/testId.ts
var f = { Common: {
	Loading: "dsh-common-loading",
	SelectTrigger: "dsh-select-trigger",
	SelectMenu: "dsh-select-menu",
	SelectOption: "dsh-select-option",
	Switch: "dsh-switch-control",
	Button: "dsh-button",
	Checkbox: "dsh-checkbox",
	IconButton: "dsh-icon-button",
	ModalBackdrop: "dsh-modal-backdrop",
	ModalCard: "dsh-modal-card",
	ModalClose: "dsh-modal-close",
	TabsList: "dsh-tabs-list",
	TabButton: "dsh-tab-button"
} };
// src/utils/classNames.ts
function p(...e) {
	return e.filter((e) => typeof e == "string" && e.trim().length > 0).join(" ");
}
// src/components/Tooltip/input-modality.ts
var m = "data-input-modality", h = !1;
typeof window < "u" && (window.addEventListener("pointerdown", () => {
	h = !0, document.documentElement.setAttribute(m, "pointer");
}, !0), window.addEventListener("keydown", (e) => {
	h = !1, e.isComposing || document.documentElement.setAttribute(m, "keyboard");
}, !0));
function g() {
	return h;
}
// src/components/Tooltip/tooltip-placement.ts
var _ = {
	right: "left",
	left: "right",
	top: "bottom",
	bottom: "top"
};
function v(e) {
	let t = Math.min(e.width, Math.max(0, e.viewportWidth - 24)), n = Math.min(e.height, Math.max(0, e.viewportHeight - 24)), r = (n) => Math.max(12, Math.min(n, e.viewportWidth - 12 - t)), i = (t) => Math.max(12, Math.min(t, e.viewportHeight - 12 - n)), a = {
		right: {
			left: e.anchor.right + 10,
			top: i((e.anchor.top + e.anchor.bottom - n) / 2)
		},
		left: {
			left: e.anchor.left - 10 - t,
			top: i((e.anchor.top + e.anchor.bottom - n) / 2)
		},
		bottom: {
			left: r(e.align === "end" ? e.anchor.right - t : (e.anchor.left + e.anchor.right - t) / 2),
			top: e.anchor.bottom + e.gap
		},
		top: {
			left: r(e.align === "end" ? e.anchor.right - t : (e.anchor.left + e.anchor.right - t) / 2),
			top: e.anchor.top - e.gap - n
		}
	}, o = e.side === "right" || e.side === "left", s = [
		e.side,
		_[e.side],
		...o ? ["bottom", "top"] : ["right", "left"]
	];
	for (let r of s) {
		let i = a[r];
		if (i.left >= 12 && i.top >= 12 && i.left + t <= e.viewportWidth - 12 && i.top + n <= e.viewportHeight - 12) return {
			...i,
			width: t,
			height: n,
			side: r,
			overflow: !1
		};
	}
	let c = a[e.side];
	return {
		left: r(c.left),
		top: i(c.top),
		width: t,
		height: n,
		side: e.side,
		overflow: !0
	};
}
// src/components/Tooltip/Tooltip.tsx
function y(t) {
	let n = e(54), { children: i, content: s, triggerMode: l, delayMs: f, className: m, triggerClassName: h, contentClassName: _, triggerElement: y, side: b, align: x, portal: S, "data-testid": C } = t, w = l === void 0 ? "hover" : l, T = f === void 0 ? 0 : f, E = b === void 0 ? "right" : b, D = x === void 0 ? "center" : x, O = S === void 0 || S, k = a(void 0), A = a(void 0), [j, M] = o(), [N, P] = o(void 0), F = a(void 0), I;
	n[0] === Symbol.for("react.memo_cache_sentinel") ? (I = () => {
		F.current !== void 0 && clearTimeout(F.current), F.current = void 0;
	}, n[0] = I) : I = n[0];
	let L = I, R;
	n[1] === Symbol.for("react.memo_cache_sentinel") ? (R = () => {
		k.current && (P({
			anchor: k.current.getBoundingClientRect(),
			width: 0,
			height: 0
		}), M(k.current.closest("[data-theme]:not(html)") ?? document.body));
	}, n[1] = R) : R = n[1];
	let z = R, B;
	n[2] === Symbol.for("react.memo_cache_sentinel") ? (B = () => {
		L(), M(void 0), P(void 0);
	}, n[2] = B) : B = n[2];
	let V = B, H;
	n[3] === T ? H = n[4] : (H = () => {
		L(), T <= 0 ? z() : F.current = setTimeout(z, T);
	}, n[3] = T, n[4] = H);
	let U = H, ee, W;
	n[5] === Symbol.for("react.memo_cache_sentinel") ? (ee = () => {
		let e = F;
		return () => {
			e.current !== void 0 && clearTimeout(e.current), e.current = void 0;
		};
	}, W = [], n[5] = ee, n[6] = W) : (ee = n[5], W = n[6]), r(ee, W);
	let te, ne;
	n[7] === j ? (te = n[8], ne = n[9]) : (te = () => {
		if (!j || !A.current) return;
		let e = () => {
			if (k.current && A.current) {
				let e = A.current.getBoundingClientRect();
				P({
					anchor: k.current.getBoundingClientRect(),
					width: e.width,
					height: e.height
				});
			}
		}, t = typeof ResizeObserver > "u" ? void 0 : new ResizeObserver(e);
		return t?.observe(A.current), window.addEventListener("resize", e), e(), () => {
			t?.disconnect(), window.removeEventListener("resize", e);
		};
	}, ne = [j], n[7] = j, n[8] = te, n[9] = ne), r(te, ne);
	let G;
	n[10] !== D || n[11] !== N || n[12] !== E ? (G = N && N.width > 0 ? v({
		anchor: N.anchor,
		width: N.width,
		height: N.height,
		viewportWidth: window.innerWidth,
		viewportHeight: window.innerHeight,
		side: E,
		align: D,
		gap: 8
	}) : void 0, n[10] = D, n[11] = N, n[12] = E, n[13] = G) : G = n[13];
	let re = G, ie;
	n[14] !== U || n[15] !== w ? (ie = (e) => {
		w === "hover" && e.pointerType !== "touch" && U();
	}, n[14] = U, n[15] = w, n[16] = ie) : ie = n[16];
	let K;
	n[17] === w ? K = n[18] : (K = () => {
		w === "hover" && V();
	}, n[17] = w, n[18] = K);
	let q;
	n[19] !== U || n[20] !== w ? (q = () => {
		w === "hover" && !g() && U();
	}, n[19] = U, n[20] = w, n[21] = q) : q = n[21];
	let ae;
	n[22] !== j || n[23] !== w ? (ae = w === "click" ? () => {
		j ? V() : z();
	} : V, n[22] = j, n[23] = w, n[24] = ae) : ae = n[24];
	let J;
	n[25] !== ie || n[26] !== K || n[27] !== q || n[28] !== ae ? (J = {
		onPointerEnter: ie,
		onPointerLeave: K,
		onFocus: q,
		onBlur: V,
		onClick: ae
	}, n[25] = ie, n[26] = K, n[27] = q, n[28] = ae, n[29] = J) : J = n[29];
	let Y = J, oe;
	n[30] !== i || n[31] !== h || n[32] !== y || n[33] !== w || n[34] !== Y ? (oe = y === "span" || w === "click" ? /* @__PURE__ */ u("span", {
		...Y,
		children: i
	}) : /* @__PURE__ */ u("button", {
		type: "button",
		className: p("dsh-tooltip-trigger", h),
		...Y,
		children: i
	}), n[30] = i, n[31] = h, n[32] = y, n[33] = w, n[34] = Y, n[35] = oe) : oe = n[35];
	let se = oe, ce;
	n[36] !== s || n[37] !== _ || n[38] !== O || n[39] !== j || n[40] !== re ? (ce = j ? /* @__PURE__ */ u("span", {
		ref: (e) => {
			A.current = e ?? void 0;
		},
		className: p("dsh-tooltip-content", O === "body" ? "dsh-core-root" : void 0, _),
		"data-theme": O === "body" ? j.getAttribute("data-theme") ?? void 0 : void 0,
		style: {
			left: re?.left ?? 0,
			top: re?.top ?? 0,
			visibility: re ? "visible" : "hidden"
		},
		children: s
	}) : void 0, n[36] = s, n[37] = _, n[38] = O, n[39] = j, n[40] = re, n[41] = ce) : ce = n[41];
	let X = ce, Z;
	n[42] === Symbol.for("react.memo_cache_sentinel") ? (Z = (e) => {
		k.current = e ?? void 0;
	}, n[42] = Z) : Z = n[42];
	let Q;
	n[43] === m ? Q = n[44] : (Q = p("dsh-tooltip", m), n[43] = m, n[44] = Q);
	let $;
	n[45] !== X || n[46] !== O || n[47] !== j ? ($ = O && j ? c(X, O === "body" ? document.body : j) : X, n[45] = X, n[46] = O, n[47] = j, n[48] = $) : $ = n[48];
	let le;
	return n[49] !== Q || n[50] !== $ || n[51] !== C || n[52] !== se ? (le = /* @__PURE__ */ d("span", {
		ref: Z,
		className: Q,
		"data-testid": C,
		children: [se, $]
	}), n[49] = Q, n[50] = $, n[51] = C, n[52] = se, n[53] = le) : le = n[53], le;
}
// src/components/Button/Button.tsx
function b(t) {
	let n = e(14), { children: r, onClick: i, variant: a, size: o, disabled: s, tooltip: c, className: l, type: d } = t, m = a === void 0 ? "secondary" : a, h = o === void 0 ? "md" : o, g = s !== void 0 && s, _ = d === void 0 ? "button" : d, v = m === "primary" && "dsh-btn-primary", b = m === "danger" && "dsh-btn-danger", x = (h === "sm" || h === "small") && "dsh-btn-sm ar-btn-sm", S;
	n[0] !== l || n[1] !== v || n[2] !== b || n[3] !== x ? (S = p("dsh-btn", v, b, x, l), n[0] = l, n[1] = v, n[2] = b, n[3] = x, n[4] = S) : S = n[4];
	let C;
	n[5] !== r || n[6] !== g || n[7] !== i || n[8] !== S || n[9] !== _ ? (C = /* @__PURE__ */ u("button", {
		type: _,
		"data-testid": f.Common.Button,
		disabled: g,
		onClick: i,
		className: S,
		children: r
	}), n[5] = r, n[6] = g, n[7] = i, n[8] = S, n[9] = _, n[10] = C) : C = n[10];
	let w = C, T;
	return n[11] !== w || n[12] !== c ? (T = c ? /* @__PURE__ */ u(y, {
		content: c,
		triggerElement: "span",
		side: "top",
		children: w
	}) : w, n[11] = w, n[12] = c, n[13] = T) : T = n[13], T;
}
// src/components/Button/CollectionAddButton.tsx
function x(t) {
	let n = e(13), r, i, a;
	n[0] === t ? (r = n[1], i = n[2], a = n[3]) : ({children: r, className: i, ...a} = t, n[0] = t, n[1] = r, n[2] = i, n[3] = a);
	let o;
	n[4] === i ? o = n[5] : (o = p("dsh-collection-add-btn", i), n[4] = i, n[5] = o);
	let s;
	n[6] === Symbol.for("react.memo_cache_sentinel") ? (s = /* @__PURE__ */ u("svg", {
		className: "dsh-collection-add-icon",
		width: "14",
		height: "14",
		viewBox: "0 0 14 14",
		focusable: "false",
		children: /* @__PURE__ */ u("path", {
			d: "M7 2v10M2 7h10",
			fill: "none",
			stroke: "currentColor",
			strokeWidth: "1.25"
		})
	}), n[6] = s) : s = n[6];
	let c;
	n[7] === r ? c = n[8] : (c = /* @__PURE__ */ u("span", { children: r }), n[7] = r, n[8] = c);
	let l;
	return n[9] !== a || n[10] !== o || n[11] !== c ? (l = /* @__PURE__ */ d(b, {
		...a,
		className: o,
		children: [s, c]
	}), n[9] = a, n[10] = o, n[11] = c, n[12] = l) : l = n[12], l;
}
// src/components/Button/IconButton.tsx
function S(t) {
	let n = e(14), { children: r, size: i, variant: a, tooltip: o, onClick: s, disabled: c, className: l } = t, d = i === void 0 ? "standard" : i, m = c !== void 0 && c, h = d === "small" && "dsh-icon-btn-sm", g = a !== void 0 && "dsh-icon-btn-flat", _ = a === "danger" && "dsh-icon-btn-danger", v;
	n[0] !== l || n[1] !== h || n[2] !== g || n[3] !== _ ? (v = p("dsh-icon-btn", h, g, _, l), n[0] = l, n[1] = h, n[2] = g, n[3] = _, n[4] = v) : v = n[4];
	let b;
	n[5] !== r || n[6] !== m || n[7] !== s || n[8] !== v || n[9] !== o ? (b = /* @__PURE__ */ u("button", {
		type: "button",
		"data-testid": f.Common.IconButton,
		"aria-label": o,
		disabled: m,
		onClick: s,
		className: v,
		children: r
	}), n[5] = r, n[6] = m, n[7] = s, n[8] = v, n[9] = o, n[10] = b) : b = n[10];
	let x = b, S;
	return n[11] !== x || n[12] !== o ? (S = o ? /* @__PURE__ */ u(y, {
		content: o,
		triggerElement: "span",
		side: "top",
		children: x
	}) : x, n[11] = x, n[12] = o, n[13] = S) : S = n[13], S;
}
// src/components/Checkbox/Checkbox.tsx
function C(t) {
	let n = e(10), { checked: r, onChange: i, disabled: a, id: o, className: s } = t, c = a !== void 0 && a, l;
	n[0] === i ? l = n[1] : (l = (e) => {
		i(e.currentTarget.checked);
	}, n[0] = i, n[1] = l);
	let d = l, m;
	n[2] === s ? m = n[3] : (m = p("dsh-checkbox", s), n[2] = s, n[3] = m);
	let h;
	return n[4] !== r || n[5] !== c || n[6] !== d || n[7] !== o || n[8] !== m ? (h = /* @__PURE__ */ u("input", {
		type: "checkbox",
		className: m,
		"data-testid": f.Common.Checkbox,
		checked: r,
		disabled: c,
		id: o,
		onChange: d
	}), n[4] = r, n[5] = c, n[6] = d, n[7] = o, n[8] = m, n[9] = h) : h = n[9], h;
}
// src/components/CodeDisclosure/CodeDisclosure.tsx
function w(t) {
	let n = e(8), { code: r, children: i, label: a } = t, o = a === void 0 ? "Показать пример кода" : a, s;
	n[0] === o ? s = n[1] : (s = /* @__PURE__ */ u("summary", { children: o }), n[0] = o, n[1] = s);
	let c;
	n[2] === r ? c = n[3] : (c = /* @__PURE__ */ u("pre", { children: /* @__PURE__ */ u("code", { children: r }) }), n[2] = r, n[3] = c);
	let l;
	return n[4] !== i || n[5] !== s || n[6] !== c ? (l = /* @__PURE__ */ d("details", {
		className: "dsh-code-disclosure",
		children: [
			s,
			i,
			c
		]
	}), n[4] = i, n[5] = s, n[6] = c, n[7] = l) : l = n[7], l;
}
// src/components/icons/CloseIcon.tsx
function T(t) {
	let n = e(3), { size: r } = t, i = r === void 0 ? 16 : r, a;
	n[0] === Symbol.for("react.memo_cache_sentinel") ? (a = /* @__PURE__ */ u("path", { d: "M6 6l12 12M18 6 6 18" }), n[0] = a) : a = n[0];
	let o;
	return n[1] === i ? o = n[2] : (o = /* @__PURE__ */ u("svg", {
		width: i,
		height: i,
		viewBox: "0 0 24 24",
		fill: "none",
		stroke: "currentColor",
		strokeWidth: "2",
		strokeLinecap: "round",
		children: a
	}), n[1] = i, n[2] = o), o;
}
// src/components/icons/InfoIcon.tsx
function E(t) {
	let n = e(6), { width: r, height: i } = t, a = r === void 0 ? 16 : r, o = i === void 0 ? 16 : i, s, c, l;
	n[0] === Symbol.for("react.memo_cache_sentinel") ? (s = /* @__PURE__ */ u("circle", {
		cx: "12",
		cy: "12",
		r: "9"
	}), c = /* @__PURE__ */ u("path", {
		d: "M12 10v6",
		strokeLinecap: "round"
	}), l = /* @__PURE__ */ u("circle", {
		cx: "12",
		cy: "7",
		r: "1",
		fill: "currentColor",
		stroke: "none"
	}), n[0] = s, n[1] = c, n[2] = l) : (s = n[0], c = n[1], l = n[2]);
	let f;
	return n[3] !== o || n[4] !== a ? (f = /* @__PURE__ */ d("svg", {
		fill: "none",
		stroke: "currentColor",
		strokeWidth: "2",
		width: a,
		height: o,
		viewBox: "0 0 24 24",
		children: [
			s,
			c,
			l
		]
	}), n[3] = o, n[4] = a, n[5] = f) : f = n[5], f;
}
// src/components/icons/RefreshIcon.tsx
function D(t) {
	let n = e(3), { size: r } = t, i = r === void 0 ? 16 : r, a;
	n[0] === Symbol.for("react.memo_cache_sentinel") ? (a = /* @__PURE__ */ u("path", { d: "M20 4v5h-5M20 9a8.5 8.5 0 1 0 0 6" }), n[0] = a) : a = n[0];
	let o;
	return n[1] === i ? o = n[2] : (o = /* @__PURE__ */ u("svg", {
		width: i,
		height: i,
		viewBox: "0 0 24 24",
		fill: "none",
		stroke: "currentColor",
		strokeWidth: "1.8",
		strokeLinecap: "round",
		strokeLinejoin: "round",
		focusable: "false",
		children: a
	}), n[1] = i, n[2] = o), o;
}
// src/components/icons/SettingsIcon.tsx
function O(t) {
	let n = e(4), { width: r, height: i } = t, a = r === void 0 ? 16 : r, o = i === void 0 ? 16 : i, s;
	n[0] === Symbol.for("react.memo_cache_sentinel") ? (s = /* @__PURE__ */ u("path", { d: "M19.14 12.94c.04-.3.06-.61.06-.94s-.02-.64-.07-.94l2.03-1.58a.5.5 0 0 0 .12-.61l-1.92-3.32a.5.5 0 0 0-.59-.21l-2.39.96a7.2 7.2 0 0 0-1.62-.92l-.36-2.57a.5.5 0 0 0-.47-.41h-3.84a.5.5 0 0 0-.47.41L9.26 5.38a7.2 7.2 0 0 0-1.62.92l-2.39-.96a.5.5 0 0 0-.59.21L2.74 8.87a.5.5 0 0 0 .12.61l2.03 1.58c-.05.3-.07.62-.07.94s.02.64.07.94l-2.03 1.58a.5.5 0 0 0-.12.61l1.92 3.32c.12.21.37.29.59.21l2.39-.96c.5.38 1.03.69 1.62.92l.36 2.57a.5.5 0 0 0 .47.41h3.84a.5.5 0 0 0 .47-.41l.36-2.57a7.2 7.2 0 0 0 1.62-.92l2.39.96a.5.5 0 0 0 .59-.21l1.92-3.32a.5.5 0 0 0-.12-.61l-2.02-1.58ZM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Z" }), n[0] = s) : s = n[0];
	let c;
	return n[1] !== o || n[2] !== a ? (c = /* @__PURE__ */ u("svg", {
		width: a,
		height: o,
		viewBox: "0 0 24 24",
		fill: "currentColor",
		children: s
	}), n[1] = o, n[2] = a, n[3] = c) : c = n[3], c;
}
// src/components/icons/TrashIcon.tsx
function k(t) {
	let n = e(7), { size: r } = t, i = r === void 0 ? 14 : r, a, o, s, c, l;
	n[0] === Symbol.for("react.memo_cache_sentinel") ? (a = /* @__PURE__ */ u("path", { d: "M1.28149 3.88831H14.7187" }), o = /* @__PURE__ */ u("path", { d: "M5.41602 3.88833V2.47962C5.41602 2.29282 5.52492 2.11366 5.71876 1.98157C5.9126 1.84948 6.17551 1.77527 6.44964 1.77527H9.55053C9.82466 1.77527 10.0876 1.84948 10.2814 1.98157C10.4753 2.11366 10.5842 2.29282 10.5842 2.47962V3.88833" }), s = /* @__PURE__ */ u("path", { d: "M2.57349 3.88831L3.19366 13.2943C3.21937 13.5502 3.33952 13.7872 3.53065 13.9593C3.72178 14.1313 3.97016 14.2259 4.22729 14.2246H11.7728C12.0299 14.2259 12.2783 14.1313 12.4694 13.9593C12.6605 13.7872 12.7807 13.5502 12.8064 13.2943L13.4266 3.88831" }), c = /* @__PURE__ */ u("path", { d: "M6.44946 6.98926V11.1238" }), l = /* @__PURE__ */ u("path", { d: "M9.55054 6.98926V11.1238" }), n[0] = a, n[1] = o, n[2] = s, n[3] = c, n[4] = l) : (a = n[0], o = n[1], s = n[2], c = n[3], l = n[4]);
	let f;
	return n[5] === i ? f = n[6] : (f = /* @__PURE__ */ d("svg", {
		width: i,
		height: i,
		viewBox: "0 0 16 16",
		fill: "none",
		stroke: "currentColor",
		strokeWidth: "1",
		focusable: "false",
		children: [
			a,
			o,
			s,
			c,
			l
		]
	}), n[5] = i, n[6] = f), f;
}
// src/components/Loader/ProgressBar.tsx
function A(t) {
	let n = e(4), { className: r } = t, i;
	n[0] === r ? i = n[1] : (i = p("dsh-progress-bar", r), n[0] = r, n[1] = i);
	let a;
	return n[2] === i ? a = n[3] : (a = /* @__PURE__ */ u("div", {
		"data-testid": f.Common.Loading,
		className: i
	}), n[2] = i, n[3] = a), a;
}
// src/components/Loader/Skeleton.tsx
function j(t) {
	let n = e(9), { width: r, height: i, markLoadingRoot: a, className: o } = t, s = r === void 0 ? "100%" : r, c = i === void 0 ? 32 : i, l = a === void 0 || a ? f.Common.Loading : void 0, d;
	n[0] !== c || n[1] !== s ? (d = {
		width: s,
		height: c
	}, n[0] = c, n[1] = s, n[2] = d) : d = n[2];
	let m;
	n[3] === o ? m = n[4] : (m = p("dsh-skeleton", o), n[3] = o, n[4] = m);
	let h;
	return n[5] !== l || n[6] !== d || n[7] !== m ? (h = /* @__PURE__ */ u("div", {
		"data-testid": l,
		style: d,
		className: m
	}), n[5] = l, n[6] = d, n[7] = m, n[8] = h) : h = n[8], h;
}
// src/components/Loader/Spinner.tsx
function M(t) {
	let n = e(7), { size: r, markLoadingRoot: i, className: a } = t, o = r === void 0 ? "standard" : r, s = i === void 0 || i ? f.Common.Loading : void 0, c = o === "small" && "dsh-spinner-sm", l;
	n[0] !== a || n[1] !== c ? (l = p("dsh-spinner", c, a), n[0] = a, n[1] = c, n[2] = l) : l = n[2];
	let d;
	return n[3] !== o || n[4] !== s || n[5] !== l ? (d = /* @__PURE__ */ u("span", {
		"data-testid": s,
		className: l,
		"data-size": o
	}), n[3] = o, n[4] = s, n[5] = l, n[6] = d) : d = n[6], d;
}
// src/components/Modal/Modal.tsx
function N(i) {
	let o = e(33), { open: s, onClose: c, title: l, headerExtra: m, footer: h, description: g, closeLabel: _, backdropClassName: v, cardClassName: b, children: x } = i, S = _ === void 0 ? "Close" : _, C = a(void 0), w = a(c), E, D;
	o[0] === c ? (E = o[1], D = o[2]) : (E = () => {
		w.current = c;
	}, D = [c], o[0] = c, o[1] = E, o[2] = D), r(E, D);
	let O, k;
	if (o[3] === s ? (O = o[4], k = o[5]) : (O = () => {
		if (!s || typeof document > "u") return;
		let e = document.activeElement, t = C.current, n = () => Array.from(t?.querySelectorAll("a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex=\"-1\"])") ?? []).filter(P), r = (e) => {
			if (e.key === "Escape") {
				w.current();
				return;
			}
			if (e.key !== "Tab" || !t) return;
			let r = n(), i = r[0], a = r.at(-1);
			!i || !a ? (e.preventDefault(), t.focus()) : e.shiftKey && (document.activeElement === i || !t.contains(document.activeElement)) ? (e.preventDefault(), a.focus()) : e.shiftKey || document.activeElement !== a && t.contains(document.activeElement) || (e.preventDefault(), i.focus());
		};
		return n()[0]?.focus(), document.addEventListener("keydown", r), () => {
			document.removeEventListener("keydown", r), e instanceof HTMLElement && e.isConnected && e.focus();
		};
	}, k = [s], o[3] = s, o[4] = O, o[5] = k), r(O, k), !s) {
		let e;
		return o[6] === Symbol.for("react.memo_cache_sentinel") ? (e = n(t), o[6] = e) : e = o[6], e;
	}
	let A;
	o[7] === v ? A = o[8] : (A = p("dsh-modal-backdrop", "ar-modal", v), o[7] = v, o[8] = A);
	let j;
	o[9] === c ? j = o[10] : (j = /* @__PURE__ */ u("button", {
		type: "button",
		className: "dsh-modal-backdrop-control",
		tabIndex: -1,
		onClick: c
	}), o[9] = c, o[10] = j);
	let M;
	o[11] === Symbol.for("react.memo_cache_sentinel") ? (M = (e) => {
		C.current = e ?? void 0;
	}, o[11] = M) : M = o[11];
	let N;
	o[12] === b ? N = o[13] : (N = p("dsh-modal-card", "ar-modal-card", b), o[12] = b, o[13] = N);
	let F;
	o[14] !== S || o[15] !== m || o[16] !== c || o[17] !== l ? (F = l !== void 0 || m !== void 0 ? /* @__PURE__ */ d("div", {
		className: "dsh-modal-header",
		children: [/* @__PURE__ */ u("div", {
			className: "dsh-modal-title",
			children: l
		}), /* @__PURE__ */ d("div", {
			className: "dsh-modal-actions ar-settings-header-right",
			children: [m, /* @__PURE__ */ u(y, {
				content: S,
				triggerElement: "span",
				side: "bottom",
				children: /* @__PURE__ */ u("button", {
					type: "button",
					"data-testid": f.Common.ModalClose,
					className: "dsh-modal-close",
					"aria-label": S,
					onClick: c,
					children: /* @__PURE__ */ u(T, { size: 16 })
				})
			})]
		})]
	}) : void 0, o[14] = S, o[15] = m, o[16] = c, o[17] = l, o[18] = F) : F = o[18];
	let I;
	o[19] === x ? I = o[20] : (I = /* @__PURE__ */ u("div", {
		className: "dsh-modal-body",
		children: x
	}), o[19] = x, o[20] = I);
	let L;
	o[21] === h ? L = o[22] : (L = h === void 0 ? void 0 : /* @__PURE__ */ u("div", {
		className: "dsh-modal-footer",
		children: h
	}), o[21] = h, o[22] = L);
	let R;
	o[23] !== g || o[24] !== F || o[25] !== I || o[26] !== L || o[27] !== N ? (R = /* @__PURE__ */ d("div", {
		ref: M,
		tabIndex: -1,
		"data-testid": f.Common.ModalCard,
		className: N,
		children: [
			F,
			g,
			I,
			L
		]
	}), o[23] = g, o[24] = F, o[25] = I, o[26] = L, o[27] = N, o[28] = R) : R = o[28];
	let z;
	return o[29] !== R || o[30] !== A || o[31] !== j ? (z = /* @__PURE__ */ d("div", {
		"data-testid": f.Common.ModalBackdrop,
		className: A,
		children: [j, R]
	}), o[29] = R, o[30] = A, o[31] = j, o[32] = z) : z = o[32], z;
}
function P(e) {
	return !e.hasAttribute("hidden") && e.getAttribute("aria-hidden") !== "true";
}
var F = { scope: "_scope_ovyue_2" }, I = "._scope_ovyue_2{--dsh-style-scope:1}.dsh-notification{z-index:10000;border:1px solid var(--dsh-ui-info);background:var(--dsh-ui-surface);width:min(440px,100vw - 32px);max-height:calc(100dvh - 40px);color:var(--dsh-ui-info);box-shadow:var(--dsh-ui-shadow-elevated);overflow-wrap:anywhere;-webkit-user-select:text;user-select:text;border-left-width:4px;border-radius:12px;padding:20px;position:fixed;bottom:20px;right:20px;overflow:auto}.dsh-notification[data-severity=error]{color:var(--dsh-ui-danger);border-color:var(--dsh-ui-danger)}.dsh-notification[data-severity=warning]{color:var(--dsh-ui-warning);border-color:var(--dsh-ui-warning)}.dsh-notification[data-severity=success]{color:var(--dsh-ui-success);border-color:var(--dsh-ui-success)}.dsh-notification-text p{white-space:pre-wrap;margin:12px 0}.dsh-notification-actions{flex-wrap:wrap;justify-content:flex-end;gap:8px;display:flex}.dsh-select,.ar-themed-select{flex:0 220px;width:220px;min-width:0;max-width:100%;position:relative}.dsh-select-full{flex:auto;width:100%}.dsh-select-trigger,.ar-themed-select-trigger{font:inherit;font-family:var(--dsw-font-family);border:1px solid var(--dsh-ui-border-strong);background:var(--dsh-ui-elevated);width:100%;height:32px;min-height:32px;color:var(--dsh-ui-text);text-align:left;cursor:pointer;border-radius:6px;justify-content:space-between;align-items:center;gap:10px;padding:0 10px;font-size:14px;transition:background-color .15s,border-color .15s,box-shadow .15s;display:flex}.dsh-select-sm .dsh-select-trigger,.dsh-select-sm .ar-themed-select-trigger{height:28px;min-height:28px;font-size:12px}.dsh-select-trigger:hover:not(:disabled),.ar-themed-select-trigger:hover:not(:disabled){background:var(--dsh-ui-hover)}.dsh-select-trigger:focus-visible,.ar-themed-select-trigger:focus-visible{box-shadow:0 0 0 2px var(--dsh-ui-focus-ring);outline:none}.dsh-select-trigger:disabled,.ar-themed-select-trigger:disabled{opacity:.55;cursor:not-allowed}.dsh-select-label,.ar-themed-select-trigger span:first-child{text-overflow:ellipsis;white-space:nowrap;overflow:hidden}.dsh-select-menu,.ar-themed-select-menu{z-index:30;border:1px solid var(--dsh-ui-border-strong);background:var(--dsh-ui-surface);max-height:220px;box-shadow:var(--dsh-ui-shadow-elevated);border-radius:8px;padding:4px;position:absolute;top:calc(100% + 4px);left:0;right:0;overflow:auto}.dsh-select-option,.ar-themed-select-menu button{width:100%;min-height:30px;font:inherit;text-align:left;cursor:pointer;background:0 0;border:0;border-radius:5px;justify-content:space-between;align-items:center;gap:8px;padding:6px 8px;font-size:14px;transition:background-color .12s;display:flex;color:var(--dsh-ui-text)!important}.dsh-select-option:hover,.dsh-select-option.active,.ar-themed-select-menu button:hover,.ar-themed-select-menu button.active{background:var(--dsh-ui-hover);color:var(--dsh-ui-text)!important}.dsh-switch,.ar-settings-switch{background:var(--dsh-ui-switch-off);cursor:pointer;border:0;border-radius:999px;align-items:center;width:36px;height:20px;padding:2px;transition:background-color .16s;display:inline-flex;position:relative}.dsh-switch[data-checked=true],.ar-settings-switch[data-checked=true]{background:var(--dsh-ui-switch-on)}.dsh-switch:disabled,.ar-settings-switch:disabled{opacity:.5;cursor:not-allowed}.dsh-switch span,.ar-settings-switch span{background:var(--dsh-ui-switch-thumb-off);border-radius:50%;width:16px;height:16px;transition:transform .16s,background-color .16s;display:block}.dsh-switch[data-checked=true] span,.ar-settings-switch[data-checked=true] span{background:var(--dsh-ui-switch-thumb-on);transform:translate(16px)}.dsh-input{box-sizing:border-box;width:100%;min-width:0;height:32px;font:inherit;font-family:var(--dsw-font-family);border:1px solid var(--dsh-ui-border-strong);background:var(--dsh-ui-elevated);color:var(--dsh-ui-text);border-radius:6px;padding:0 10px;font-size:14px;transition:border-color .15s,box-shadow .15s,background-color .15s}.dsh-input-sm{height:28px;font-size:12px}.dsh-icon-btn-sm{width:28px;height:28px;font-size:12px}.dsh-spinner-sm{width:14px;height:14px}.dsh-code-disclosure{margin:12px 0;font-size:13px}.dsh-code-disclosure summary{cursor:pointer;color:var(--dsh-ui-muted)}.dsh-code-disclosure pre{border-radius:var(--dsw-radius-sm);background:var(--dsh-ui-elevated);font:12px/1.5 var(--ds-font-family-code);white-space:pre-wrap;margin:8px 0 0;padding:10px;overflow:auto}.dsh-input:hover:not(:disabled){background:var(--dsh-ui-hover)}.dsh-input:focus-visible{box-shadow:0 0 0 2px var(--dsh-ui-focus-ring);outline:none}.dsh-input:disabled{opacity:.55;cursor:not-allowed}.dsh-text-field-validation{width:100%;min-width:0;display:block}.dsh-field-error{color:var(--dsh-ui-danger);overflow-wrap:anywhere;margin-block-start:4px;font-size:12px;line-height:1.4;display:block}.dsh-input[data-invalid=true],.dsh-select-trigger[data-invalid=true]{border-color:var(--dsh-ui-danger)}.dsh-checkbox,.dsh-core-root input[type=checkbox]{width:16px;height:16px;accent-color:var(--dsw-alias-brand-primary);cursor:pointer;margin:0}.dsh-checkbox:focus-visible,.dsh-core-root input[type=checkbox]:focus-visible{outline:2px solid var(--dsh-ui-accent);outline-offset:2px}.dsh-checkbox:disabled,.dsh-core-root input[type=checkbox]:disabled{cursor:not-allowed;opacity:.55}.dsh-btn{font-family:var(--dsw-font-family);border:1px solid var(--dsh-ui-border-strong);background:var(--dsh-ui-elevated);height:32px;min-height:32px;color:var(--dsh-ui-text);white-space:nowrap;cursor:pointer;border-radius:6px;justify-content:center;align-items:center;gap:6px;padding:0 12px;font-size:12px;font-weight:500;transition:background-color .15s,border-color .15s;display:inline-flex}.dsh-btn:hover:not(:disabled){background:var(--dsh-ui-hover)}.dsh-btn:disabled{opacity:.55;cursor:not-allowed}.dsh-btn-primary{background:var(--dsh-ui-primary-bg);color:var(--dsh-ui-primary-fg);border-color:#0000}.dsh-btn-primary:hover:not(:disabled){background:color-mix(in srgb, var(--dsh-ui-primary-bg) 90%, var(--dsh-ui-primary-fg));color:var(--dsh-ui-primary-fg)}.dsh-btn-danger{color:var(--dsh-ui-danger);border-color:var(--dsh-ui-danger-soft);background:var(--dsh-ui-danger-soft)}.dsh-btn-sm{height:28px;min-height:28px;padding:0 10px;font-size:11px}.dsh-btn.dsh-collection-add-btn{box-sizing:border-box;border:1px dashed var(--dsw-alias-border-l3,var(--dsh-ui-border-strong));border-radius:var(--dsw-radius-lg,12px);width:100%;min-width:0;height:auto;min-height:44px;color:var(--dsw-alias-label-primary,var(--dsh-ui-text));font:inherit;white-space:normal;overflow-wrap:anywhere;background:0 0;flex:1 1 0;gap:6px;padding:10px 14px;font-size:14px;font-weight:400;line-height:22px}.dsh-collection-add-icon{flex:none}.dsh-collection-add-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,var(--dsh-ui-hover))}.dsh-collection-add-btn:active:not(:disabled){background:var(--dsh-ui-active)}.dsh-collection-add-btn:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsh-ui-focus-ring));outline-offset:2px}.dsh-collection-add-btn:disabled{opacity:.4;cursor:default}.dsh-icon-btn{border:1px solid var(--dsh-ui-border-strong);background:var(--dsh-ui-elevated);width:32px;min-width:32px;height:32px;min-height:32px;color:var(--dsh-ui-text);cursor:pointer;border-radius:6px;flex-shrink:0;justify-content:center;align-items:center;padding:0;transition:background-color .15s;display:inline-flex}.dsh-icon-btn:hover:not(:disabled):where(:not(.dsh-icon-btn-flat)){background:var(--dsh-ui-hover)}.dsh-icon-btn-flat{box-sizing:border-box;border-radius:var(--dsw-radius-sm,6px);color:var(--dsw-alias-label-tertiary,var(--dsh-ui-tertiary));background:0 0;border:none}.dsh-icon-btn-flat.dsh-icon-btn-sm{width:28px;min-width:28px;height:28px;min-height:28px}.dsh-icon-btn-flat:disabled{opacity:.4;cursor:default}.dsh-icon-btn-flat:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsh-ui-focus-ring));outline-offset:2px}@media (hover:hover){.dsh-icon-btn-flat:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,var(--dsh-ui-hover));color:var(--dsw-alias-label-primary,var(--dsh-ui-text))}.dsh-icon-btn-danger:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-danger,var(--dsh-ui-danger-soft));color:var(--dsw-alias-state-error-primary,var(--dsh-ui-danger))}}.dsh-icon-btn-flat:active:not(:disabled){background:var(--dsh-ui-active)}.dsh-icon-btn-danger:active:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-danger,var(--dsh-ui-danger-soft));color:var(--dsw-alias-state-error-primary,var(--dsh-ui-danger))}.dsh-tabs{border:1px solid var(--dsh-ui-border);background:var(--dsh-ui-elevated);border-radius:8px;align-items:center;gap:4px;width:fit-content;max-width:100%;padding:3px;display:inline-flex}.dsh-radio-card-group{box-sizing:border-box;width:100%;min-width:0;color:var(--dsh-ui-text);border:0;margin:0;padding:0}.dsh-radio-card-legend{overflow-wrap:anywhere;max-width:100%;margin-bottom:10px;padding:0}.dsh-radio-card-options{grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:10px;min-width:0;display:grid}.dsh-radio-card{box-sizing:border-box;border:1px solid var(--dsh-ui-border-strong);background:var(--dsh-ui-surface);min-width:0;min-height:44px;color:var(--dsh-ui-text);cursor:pointer;border-radius:10px;align-items:flex-start;gap:10px;padding:14px;display:flex}.dsh-radio-card:hover:not(:has(input:disabled)){background:var(--dsh-ui-hover)}.dsh-radio-card:has(input:checked){border-color:var(--dsh-ui-accent);box-shadow:inset 0 0 0 1px var(--dsh-ui-accent);background:var(--dsh-ui-elevated)}.dsh-radio-card:has(input:focus-visible){outline:2px solid var(--dsh-ui-focus-ring);outline-offset:2px}.dsh-radio-card:has(input:disabled){opacity:.55;cursor:not-allowed}.dsh-radio-card input{width:16px;height:16px;accent-color:var(--dsh-ui-accent);cursor:inherit;flex:none;margin:2px 0 0}.dsh-radio-card-content{overflow-wrap:anywhere;gap:6px;min-width:0;display:grid}.dsh-radio-card-title{font-weight:600}.dsh-radio-card-description{color:var(--dsh-ui-muted);line-height:1.5}.dsh-tab{height:28px;color:var(--dsh-ui-muted);font:inherit;cursor:pointer;white-space:nowrap;background:0 0;border:1px solid #0000;border-radius:6px;align-items:center;gap:6px;padding:0 12px;font-size:12px;font-weight:500;transition:background-color .15s,color .15s;display:inline-flex}.dsh-tab.active{background:var(--dsh-ui-surface);color:var(--dsh-ui-text);border-color:var(--dsh-ui-border-strong)}.dsh-modal-backdrop{z-index:1000;background:var(--dsh-ui-backdrop);place-items:center;padding:16px;display:grid;position:fixed;inset:0;overflow:auto}.dsh-modal-backdrop-control{background:0 0;border:0;width:100%;height:100%;padding:0;position:absolute;inset:0}.dsh-modal-card{z-index:1;background:var(--dsh-ui-bg-modal);width:min(760px,100%);max-height:calc(100dvh - 32px);color:var(--dsh-ui-text);border:1px solid var(--dsh-ui-border-strong);box-shadow:var(--dsh-ui-shadow-elevated);border-radius:10px;position:relative;overflow:auto}.dsh-modal-header{border-bottom:1px solid var(--dsh-ui-border);justify-content:space-between;align-items:center;gap:16px;padding:12px 16px;display:flex}.dsh-modal-close{width:28px;height:28px;color:var(--dsh-ui-text);cursor:pointer;background:0 0;border:0;border-radius:50%;place-items:center;padding:0;font-size:22px;line-height:1;display:inline-grid}.dsh-modal-close:hover{background:var(--dsh-ui-hover)}.dsh-modal-body{padding:16px}.dsh-modal-footer{border-top:1px solid var(--dsh-ui-border);justify-content:flex-end;gap:8px;padding:12px 16px;display:flex}.dsh-modal-title{overflow-wrap:anywhere;flex:auto;min-width:0;font-size:18px;font-weight:600;line-height:24px}.dsh-modal-actions{flex:none;align-items:center;gap:8px;display:flex}@keyframes dsh-pulse{0%,to{opacity:.55}50%{opacity:.9}}@keyframes dsh-spin{to{transform:rotate(360deg)}}.dsh-skeleton{background:var(--dsh-ui-elevated);border-radius:6px;animation:1.4s ease-in-out infinite dsh-pulse;display:block}.dsh-spinner{box-sizing:border-box;border:2px solid var(--dsw-alias-border-l2,var(--dsh-ui-border-strong));border-top-color:var(--dsw-alias-label-tertiary,var(--dsh-ui-muted));corner-shape:round;border-radius:50%;flex-shrink:0;width:20px;height:20px;animation:.8s linear infinite dsh-spin;display:inline-block}.dsh-progress-bar{background:var(--dsh-ui-elevated);border-radius:999px;width:100%;height:3px;position:relative;overflow:hidden}.dsh-progress-bar:after{content:\"\";background:var(--dsh-ui-accent);animation:1.1s ease-in-out infinite dsh-pulse;position:absolute;inset:0}.dsh-linear-progress{background:var(--dsw-alias-border-l3);border-radius:999px;width:100%;height:6px;position:relative;overflow:hidden}.dsh-linear-progress[data-size=small]{height:4px}.dsh-linear-progress:before{content:\"\";width:var(--dsh-progress-value,0%);border-radius:inherit;background:var(--dsh-progress-color,var(--dsw-alias-label-tertiary));transition:width .16s;position:absolute;inset:0 auto 0 0}.dsh-circular-progress{flex:none;display:block;overflow:visible}.dsh-circular-progress-track{fill:none;stroke:var(--dsw-alias-border-l3)}.dsh-circular-progress-fill{fill:none;stroke:var(--dsh-progress-color,var(--dsw-alias-label-tertiary));stroke-linecap:round}.dsh-tooltip{flex:none;align-items:center;display:inline-flex}.dsh-tooltip-trigger{appearance:none;border-radius:var(--dsw-radius-sm);color:inherit;font:inherit;text-align:inherit;cursor:pointer;background:0 0;border:0;flex:none;justify-content:center;align-items:center;margin:0;padding:0;display:inline-flex}.dsh-popover{align-items:center;display:inline-flex}.dsh-popover-trigger{color:inherit;font:inherit;cursor:pointer;background:0 0;border:0;align-items:center;padding:0;display:inline-flex}.dsh-tooltip-trigger:focus-visible,.dsh-popover-trigger:focus-visible{outline:2px solid var(--dsw-alias-button-info-fill);outline-offset:2px}.dsh-tooltip-content,.dsh-popover-content{font-family:var(--dsw-font-family);z-index:1100;box-sizing:border-box;max-height:calc(100dvh - 12px - max(12px, var(--dsh-frame-overlay-top,12px)));border:0;min-height:0;margin:0;line-height:20px;position:fixed;overflow:auto}.dsh-tooltip-content{border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-tooltip-bg,var(--dsh-ui-text));--dsh-tooltip-surface:var(--dsw-specific-menu);--dsh-tooltip-radius:var(--dsw-radius-lg);width:max-content;max-width:min(50vw,100vw - 24px);color:var(--dsw-alias-tooltip-label,var(--dsh-ui-bg-modal));cursor:default;white-space:pre-line;overflow-wrap:break-word;pointer-events:none;padding:3px 7px;font-size:13px;line-height:20px}.dsh-popover-content{border-radius:var(--dsw-radius-lg,12px);background:var(--dsw-specific-menu,var(--dsh-ui-bg-modal));width:min(264px,100vw - 24px);-webkit-backdrop-filter:var(--dsw-menu-backdrop-filter,none);backdrop-filter:var(--dsw-menu-backdrop-filter,none);--dsw-elevation-stroke-color:var(--dsw-alias-border-l1,var(--dsh-ui-border));box-shadow:var(--dsw-elevation-prominent,var(--dsh-ui-shadow-elevated));color:var(--dsw-alias-label-secondary,var(--dsh-ui-muted));overflow-wrap:anywhere;-webkit-user-select:text;user-select:text;position-area:none;top:max(12px, var(--dsh-frame-overlay-top,12px));bottom:max(12px, anchor(top) + 8px);left:max(12px, anchor(left));position-try-fallbacks:--dsh-core-popover-window, --dsh-core-popover-opposite, --dsh-core-popover-wide-opposite, --dsh-core-popover-tall, --dsh-core-popover-viewport;place-self:end start;height:fit-content;padding:12px;font-size:12px;right:12px}@position-try --dsh-core-popover-window{}@position-try --dsh-core-popover-opposite{}@position-try --dsh-core-popover-wide-opposite{}@position-try --dsh-core-popover-tall{}@position-try --dsh-core-popover-viewport{}", L = {
	bgPage: "transparent",
	bgModal: "#1b1b1e",
	surface: "#1c1c1f",
	elevated: "#242428",
	hover: "#2c2c31",
	active: "#35353b",
	border: "rgba(255, 255, 255, 0.09)",
	borderStrong: "rgba(255, 255, 255, 0.16)",
	focusRing: "rgba(59, 130, 246, 0.45)",
	text: "#f2f2f5",
	muted: "#a1a1aa",
	tertiary: "#71717a",
	accent: "#3b82f6",
	accentHover: "#2563eb",
	onAccent: "#ffffff",
	primaryBg: "#f2f2f5",
	primaryFg: "#151517",
	switchOff: "rgba(255, 255, 255, 0.24)",
	switchOn: "#f2f2f5",
	switchThumbOff: "#a1a1aa",
	switchThumbOn: "#151517",
	info: "#60a5fa",
	infoSoft: "rgba(37, 99, 235, 0.16)",
	success: "#34d399",
	successSoft: "rgba(16, 185, 129, 0.16)",
	warning: "#fbbf24",
	warningSoft: "rgba(217, 119, 6, 0.16)",
	danger: "#ef4444",
	dangerSoft: "rgba(239, 68, 68, 0.12)",
	backdrop: "rgba(0, 0, 0, 0.6)",
	shadowElevated: "0 10px 28px rgba(0, 0, 0, 0.28)"
}, R = {
	bgPage: "transparent",
	bgModal: "#ffffff",
	surface: "#ffffff",
	elevated: "#f4f4f5",
	hover: "#e4e4e7",
	active: "#d4d4d8",
	border: "#e4e4e7",
	borderStrong: "#d4d4d8",
	focusRing: "rgba(37, 99, 235, 0.35)",
	text: "#0f1115",
	muted: "#52525b",
	tertiary: "#71717a",
	accent: "#2563eb",
	accentHover: "#1d4ed8",
	onAccent: "#ffffff",
	primaryBg: "#0f1115",
	primaryFg: "#ffffff",
	switchOff: "#d4d4d8",
	switchOn: "#0f1115",
	switchThumbOff: "#ffffff",
	switchThumbOn: "#ffffff",
	info: "#1d4ed8",
	infoSoft: "rgba(37, 99, 235, 0.1)",
	success: "#047857",
	successSoft: "rgba(5, 150, 105, 0.1)",
	warning: "#b45309",
	warningSoft: "rgba(180, 83, 9, 0.1)",
	danger: "#dc2626",
	dangerSoft: "rgba(220, 38, 38, 0.1)",
	backdrop: "rgba(0, 0, 0, 0.48)",
	shadowElevated: "0 10px 28px rgba(15, 17, 21, 0.14)"
}, z = /* @__PURE__ */ new Map([["dark", {
	id: "dark",
	baseMode: "dark",
	tokens: L
}], ["light", {
	id: "light",
	baseMode: "light",
	tokens: R
}]]), B = /* @__PURE__ */ new Set(), V = 0;
function H() {
	return V;
}
function U(e) {
	return B.add(e), () => {
		B.delete(e);
	};
}
function ee(e) {
	z.set(e.id, e), V += 1, B.forEach((e) => {
		e();
	});
}
function W(e) {
	return z.get(e) ?? {
		id: "dark",
		baseMode: "dark",
		tokens: L
	};
}
function te() {
	return [...z.values()];
}
var ne = [
	["bgPage", "--dsh-ui-bg-page"],
	["bgModal", "--dsh-ui-bg-modal"],
	["surface", "--dsh-ui-surface"],
	["elevated", "--dsh-ui-elevated"],
	["hover", "--dsh-ui-hover"],
	["active", "--dsh-ui-active"],
	["border", "--dsh-ui-border"],
	["borderStrong", "--dsh-ui-border-strong"],
	["focusRing", "--dsh-ui-focus-ring"],
	["text", "--dsh-ui-text"],
	["muted", "--dsh-ui-muted"],
	["tertiary", "--dsh-ui-tertiary"],
	["accent", "--dsh-ui-accent"],
	["accentHover", "--dsh-ui-accent-hover"],
	["onAccent", "--dsh-ui-on-accent"],
	["primaryBg", "--dsh-ui-primary-bg"],
	["primaryFg", "--dsh-ui-primary-fg"],
	["switchOff", "--dsh-ui-switch-off"],
	["switchOn", "--dsh-ui-switch-on"],
	["switchThumbOff", "--dsh-ui-switch-thumb-off"],
	["switchThumbOn", "--dsh-ui-switch-thumb-on"],
	["info", "--dsh-ui-info"],
	["infoSoft", "--dsh-ui-info-soft"],
	["success", "--dsh-ui-success"],
	["successSoft", "--dsh-ui-success-soft"],
	["warning", "--dsh-ui-warning"],
	["warningSoft", "--dsh-ui-warning-soft"],
	["danger", "--dsh-ui-danger"],
	["dangerSoft", "--dsh-ui-danger-soft"],
	["backdrop", "--dsh-ui-backdrop"],
	["shadowElevated", "--dsh-ui-shadow-elevated"]
];
function G(e, t) {
	let n = t ? {
		...e,
		...t
	} : e;
	return ne.map(([e, t]) => `${t}:${n[e]}`).join(";");
}
// src/theme/styles.ts
var re = "kalex-dsh-core-theme-styles", ie = F.scope;
function K(e = [
	".dsh-core-root",
	".ar-root",
	".ar-settings-root"
]) {
	let t = e.join(","), n = G(W("dark").tokens), r = e.map((e) => `${e}[data-theme="light"]`).join(","), i = G(W("light").tokens), a = te();
	return `${t}{${n}}\n${r}{${i}}\n${(Array.isArray(a) ? a : []).filter((e) => e.id !== "dark" && e.id !== "light").map((t) => `${e.map((e) => `${e}[data-theme="${t.id}"]`).join(",")}{${G(t.tokens)}}`).join("\n")}\n${I}`;
}
var q = /* @__PURE__ */ new Map(), ae = !1;
function J() {
	if (typeof document < "u") for (let [e, t] of q) {
		let n = document.getElementById(e);
		n && (n.textContent = t ? `${K()}\n${t}` : K());
	}
}
function Y(e = re, t) {
	if (typeof document > "u" || !document.head) return;
	q.set(e, t);
	let n = document.getElementById(e);
	n || (n = document.createElement("style"), n.id = e, document.head.appendChild(n)), n.textContent = t ? `${K()}\n${t}` : K(), ae ||= (U(J), !0);
}
// src/components/Notification/useNotificationCopy.ts
function oe(t) {
	let n = e(3), r = a(null), i;
	n[0] === Symbol.for("react.memo_cache_sentinel") ? (i = () => {
		let e = r.current;
		if (!e) return;
		let t = document.createRange();
		t.selectNodeContents(e);
		let n = window.getSelection();
		n?.removeAllRanges(), n?.addRange(t);
	}, n[0] = i) : i = n[0];
	let o = i, s;
	return n[1] === t ? s = n[2] : (s = {
		copy: () => {
			navigator.clipboard ? navigator.clipboard.writeText(t).catch(o) : o();
		},
		textRef: r
	}, n[1] = t, n[2] = s), s;
}
// src/components/Notification/Notification.tsx
function se(t) {
	let n = e(13), { severity: r, title: i, message: a, onClose: s, copyLabel: f, closeLabel: p } = t, [m, h] = o(null), { copy: g, textRef: _ } = oe(`${i}\n${a}`), v;
	n[0] === Symbol.for("react.memo_cache_sentinel") ? (v = /* @__PURE__ */ u("span", {
		ref: h,
		hidden: !0
	}), n[0] = v) : v = n[0];
	let y;
	n[1] !== m || n[2] !== p || n[3] !== g || n[4] !== f || n[5] !== a || n[6] !== s || n[7] !== r || n[8] !== _ || n[9] !== i ? (y = m && c(/* @__PURE__ */ d("aside", {
		className: `${ie} dsh-notification`,
		"data-severity": r,
		children: [/* @__PURE__ */ d("div", {
			ref: _,
			className: "dsh-notification-text",
			children: [/* @__PURE__ */ u("strong", { children: i }), /* @__PURE__ */ u("p", { children: a })]
		}), /* @__PURE__ */ d("div", {
			className: "dsh-notification-actions",
			children: [/* @__PURE__ */ u(b, {
				onClick: g,
				children: f
			}), /* @__PURE__ */ u(b, {
				onClick: s,
				children: p
			})]
		})]
	}), m.closest("[data-theme]:not(html)") ?? m.ownerDocument.body), n[1] = m, n[2] = p, n[3] = g, n[4] = f, n[5] = a, n[6] = s, n[7] = r, n[8] = _, n[9] = i, n[10] = y) : y = n[10];
	let x;
	return n[11] === y ? x = n[12] : (x = /* @__PURE__ */ d(l, { children: [v, y] }), n[11] = y, n[12] = x), x;
}
// src/components/Popover/Popover.tsx
function ce(t) {
	let s = e(26), { children: l, content: f, triggerClassName: m, contentClassName: h, triggerElement: g } = t, _ = i(), v;
	s[0] === _ ? v = s[1] : (v = _.replaceAll(":", ""), s[0] = _, s[1] = v);
	let y = `--dsh-core-popover-${v}`, [b, x] = o(), S = a(null), C = a(null), w, T;
	s[2] === b ? (w = s[3], T = s[4]) : (w = () => {
		if (!b) return;
		let e = (e) => {
			let t = e.target;
			!(t instanceof Node) || S.current?.contains(t) || C.current?.contains(t) || x(void 0);
		}, t = (e) => {
			e.key === "Escape" && x(void 0);
		};
		return document.addEventListener("pointerdown", e, !0), document.addEventListener("keydown", t), () => {
			document.removeEventListener("pointerdown", e, !0), document.removeEventListener("keydown", t);
		};
	}, T = [b], s[2] = b, s[3] = w, s[4] = T), r(w, T);
	let E;
	s[5] === y ? E = s[6] : (E = { positionAnchor: y }, s[5] = y, s[6] = E);
	let D = E, O;
	s[7] !== f || s[8] !== h || s[9] !== D || s[10] !== _ || s[11] !== b ? (O = b ? c(/* @__PURE__ */ u("div", {
		ref: C,
		id: _,
		role: "dialog",
		className: p("dsh-popover-content", h),
		style: D,
		children: f
	}), b) : void 0, s[7] = f, s[8] = h, s[9] = D, s[10] = _, s[11] = b, s[12] = O) : O = s[12];
	let k = O, A;
	s[13] === b ? A = s[14] : (A = (e) => x(b ? void 0 : e.currentTarget.closest("[data-theme]:not(html)") ?? document.body), s[13] = b, s[14] = A);
	let j;
	if (s[15] !== l || s[16] !== A || s[17] !== m || s[18] !== g) {
		let e = { onClick: A };
		j = g === void 0 ? n("button", {
			type: "button",
			className: p("dsh-popover-trigger", m),
			...e
		}, l) : n(g, {
			className: p("dsh-popover-trigger", m),
			...e
		}, l), s[15] = l, s[16] = A, s[17] = m, s[18] = g, s[19] = j;
	} else j = s[19];
	let M = j, N;
	s[20] === y ? N = s[21] : (N = { anchorName: y }, s[20] = y, s[21] = N);
	let P = N, F;
	return s[22] !== k || s[23] !== P || s[24] !== M ? (F = /* @__PURE__ */ d("span", {
		ref: S,
		className: "dsh-popover",
		style: P,
		children: [M, k]
	}), s[22] = k, s[23] = P, s[24] = M, s[25] = F) : F = s[25], F;
}
// src/components/Progress/progressOptions.ts
function X(e) {
	return !e || e === "default" ? "var(--dsw-alias-label-tertiary)" : e === "accent" ? "var(--dsw-alias-button-info-fill)" : e;
}
// src/components/Progress/CircularProgress.tsx
function Z(t) {
	let n = e(26), { value: r, size: i, color: a, className: o } = t, s = i === void 0 ? "standard" : i, c = a === void 0 ? "default" : a, l;
	n[0] === r ? l = n[1] : (l = Number.isFinite(r) ? Math.min(100, Math.max(0, r)) : 0, n[0] = r, n[1] = l);
	let f = l, m = s === "small" ? 14 : 20, h = m / 2, g = s === "small" ? 2 : 2.5, _ = s === "small" ? 5.5 : h - g / 2, v = 2 * Math.PI * _, y;
	n[2] === o ? y = n[3] : (y = p("dsh-circular-progress", o), n[2] = o, n[3] = y);
	let b = `0 0 ${m} ${m}`, x;
	n[4] === c ? x = n[5] : (x = X(c), n[4] = c, n[5] = x);
	let S;
	n[6] === x ? S = n[7] : (S = { "--dsh-progress-color": x }, n[6] = x, n[7] = S);
	let C = S, w;
	n[8] !== h || n[9] !== _ || n[10] !== g ? (w = /* @__PURE__ */ u("circle", {
		className: "dsh-circular-progress-track",
		cx: h,
		cy: h,
		r: _,
		strokeWidth: g
	}), n[8] = h, n[9] = _, n[10] = g, n[11] = w) : w = n[11];
	let T = `${v * f / 100} ${v}`, E = `rotate(-90 ${h} ${h})`, D;
	n[12] !== h || n[13] !== _ || n[14] !== g || n[15] !== T || n[16] !== E ? (D = /* @__PURE__ */ u("circle", {
		className: "dsh-circular-progress-fill",
		cx: h,
		cy: h,
		r: _,
		strokeWidth: g,
		strokeDasharray: T,
		transform: E
	}), n[12] = h, n[13] = _, n[14] = g, n[15] = T, n[16] = E, n[17] = D) : D = n[17];
	let O;
	return n[18] !== m || n[19] !== s || n[20] !== D || n[21] !== y || n[22] !== b || n[23] !== C || n[24] !== w ? (O = /* @__PURE__ */ d("svg", {
		className: y,
		"data-size": s,
		viewBox: b,
		width: m,
		height: m,
		style: C,
		children: [w, D]
	}), n[18] = m, n[19] = s, n[20] = D, n[21] = y, n[22] = b, n[23] = C, n[24] = w, n[25] = O) : O = n[25], O;
}
// src/components/Progress/LinearProgress.tsx
function Q(t) {
	let n = e(13), { value: r, size: i, color: a, className: o } = t, s = i === void 0 ? "standard" : i, c = a === void 0 ? "accent" : a, l;
	n[0] === r ? l = n[1] : (l = Number.isFinite(r) ? Math.min(100, Math.max(0, r)) : 0, n[0] = r, n[1] = l);
	let d = l, f;
	n[2] === o ? f = n[3] : (f = p("dsh-linear-progress", o), n[2] = o, n[3] = f);
	let m = `${d}%`, h;
	n[4] === c ? h = n[5] : (h = X(c), n[4] = c, n[5] = h);
	let g;
	n[6] !== m || n[7] !== h ? (g = {
		"--dsh-progress-value": m,
		"--dsh-progress-color": h
	}, n[6] = m, n[7] = h, n[8] = g) : g = n[8];
	let _ = g, v;
	return n[9] !== s || n[10] !== f || n[11] !== _ ? (v = /* @__PURE__ */ u("div", {
		className: f,
		"data-size": s,
		style: _
	}), n[9] = s, n[10] = f, n[11] = _, n[12] = v) : v = n[12], v;
}
// src/components/RadioCardGroup/RadioCardGroup.tsx
function $(t) {
	let n = e(20), { name: r, label: i, value: a, options: o, onChange: s, disabled: c, className: l } = t, f = c !== void 0 && c, m;
	n[0] === l ? m = n[1] : (m = p("dsh-radio-card-group", l), n[0] = l, n[1] = m);
	let h;
	n[2] === i ? h = n[3] : (h = /* @__PURE__ */ u("legend", {
		className: "dsh-radio-card-legend",
		children: i
	}), n[2] = i, n[3] = h);
	let g;
	if (n[4] !== r || n[5] !== s || n[6] !== o || n[7] !== a) {
		let e;
		n[9] !== r || n[10] !== s || n[11] !== a ? (e = (e) => /* @__PURE__ */ d("label", {
			className: "dsh-radio-card",
			children: [/* @__PURE__ */ u("input", {
				type: "radio",
				name: r,
				value: e.value,
				checked: a === e.value,
				onChange: () => s(e.value)
			}), /* @__PURE__ */ d("span", {
				className: "dsh-radio-card-content",
				children: [/* @__PURE__ */ u("span", {
					className: "dsh-radio-card-title",
					children: e.label
				}), /* @__PURE__ */ u("span", {
					className: "dsh-radio-card-description",
					id: `${r}-${e.value}-description`,
					children: e.description
				})]
			})]
		}, e.value), n[9] = r, n[10] = s, n[11] = a, n[12] = e) : e = n[12], g = o.map(e), n[4] = r, n[5] = s, n[6] = o, n[7] = a, n[8] = g;
	} else g = n[8];
	let _;
	n[13] === g ? _ = n[14] : (_ = /* @__PURE__ */ u("div", {
		className: "dsh-radio-card-options",
		children: g
	}), n[13] = g, n[14] = _);
	let v;
	return n[15] !== f || n[16] !== m || n[17] !== h || n[18] !== _ ? (v = /* @__PURE__ */ d("fieldset", {
		className: m,
		disabled: f,
		children: [h, _]
	}), n[15] = f, n[16] = m, n[17] = h, n[18] = _, n[19] = v) : v = n[19], v;
}
// src/components/SwitchControl/SwitchControl.tsx
function le(t) {
	let n = e(12), { checked: r, onChange: i, disabled: a, className: o } = t, s = a !== void 0 && a, c;
	n[0] === o ? c = n[1] : (c = p("dsh-switch", "ar-settings-switch", o), n[0] = o, n[1] = c);
	let l;
	n[2] !== r || n[3] !== s || n[4] !== i ? (l = () => {
		s || i(!r);
	}, n[2] = r, n[3] = s, n[4] = i, n[5] = l) : l = n[5];
	let d;
	n[6] === Symbol.for("react.memo_cache_sentinel") ? (d = /* @__PURE__ */ u("span", {}), n[6] = d) : d = n[6];
	let m;
	return n[7] !== r || n[8] !== s || n[9] !== c || n[10] !== l ? (m = /* @__PURE__ */ u("button", {
		type: "button",
		"data-testid": f.Common.Switch,
		"data-checked": r,
		disabled: s,
		className: c,
		onClick: l,
		children: d
	}), n[7] = r, n[8] = s, n[9] = c, n[10] = l, n[11] = m) : m = n[11], m;
}
// src/components/Tabs/Tabs.tsx
function ue(t) {
	let n = e(14), { items: r, activeValue: i, onChange: a, className: o, tabClassName: s } = t, c;
	n[0] === o ? c = n[1] : (c = p("dsh-tabs", "ar-tabs", o), n[0] = o, n[1] = c);
	let l;
	if (n[2] !== i || n[3] !== r || n[4] !== a || n[5] !== s) {
		let e;
		n[7] !== i || n[8] !== a || n[9] !== s ? (e = (e) => {
			let t = e.value === i;
			return /* @__PURE__ */ u("button", {
				type: "button",
				"data-testid": f.Common.TabButton,
				disabled: e.disabled,
				className: p("dsh-tab", "ar-tab", t && "active", s),
				onClick: () => {
					!e.disabled && e.value !== i && a(e.value);
				},
				children: e.label
			}, e.value);
		}, n[7] = i, n[8] = a, n[9] = s, n[10] = e) : e = n[10], l = r.map(e), n[2] = i, n[3] = r, n[4] = a, n[5] = s, n[6] = l;
	} else l = n[6];
	let d;
	return n[11] !== c || n[12] !== l ? (d = /* @__PURE__ */ u("div", {
		"data-testid": f.Common.TabsList,
		className: c,
		children: l
	}), n[11] = c, n[12] = l, n[13] = d) : d = n[13], d;
}
// src/components/FieldError/FieldError.tsx
function de(t) {
	let n = e(2), { error: r } = t, i;
	return n[0] === r ? i = n[1] : (i = r ? /* @__PURE__ */ u("span", {
		className: "dsh-field-error",
		children: r
	}) : null, n[0] = r, n[1] = i), i;
}
// src/components/TextField/TextField.tsx
function fe(t) {
	let n = e(22), { value: r, size: i, onChange: a, placeholder: o, disabled: s, type: c, className: l, id: f, maxLength: m, autoComplete: h, spellCheck: g, error: _ } = t, v = i === void 0 ? "standard" : i, y = s !== void 0 && s, b = c === void 0 ? "text" : c, x;
	n[0] === a ? x = n[1] : (x = (e) => a(e.currentTarget.value), n[0] = a, n[1] = x);
	let S = x, C = v === "small" && "dsh-input-sm", w;
	n[2] !== l || n[3] !== C ? (w = p("dsh-input", C, l), n[2] = l, n[3] = C, n[4] = w) : w = n[4];
	let T = _ ? !0 : void 0, E;
	n[5] !== h || n[6] !== y || n[7] !== S || n[8] !== f || n[9] !== m || n[10] !== o || n[11] !== v || n[12] !== g || n[13] !== w || n[14] !== T || n[15] !== b || n[16] !== r ? (E = /* @__PURE__ */ u("input", {
		type: b,
		className: w,
		"data-size": v,
		"data-invalid": T,
		value: r,
		onChange: S,
		placeholder: o,
		disabled: y,
		id: f,
		maxLength: m,
		autoComplete: h,
		spellCheck: g
	}), n[5] = h, n[6] = y, n[7] = S, n[8] = f, n[9] = m, n[10] = o, n[11] = v, n[12] = g, n[13] = w, n[14] = T, n[15] = b, n[16] = r, n[17] = E) : E = n[17];
	let D = E, O;
	return n[18] !== _ || n[19] !== D || n[20] !== t ? (O = Object.hasOwn(t, "error") ? /* @__PURE__ */ d("span", {
		className: "dsh-text-field-validation",
		children: [D, /* @__PURE__ */ u(de, { error: _ })]
	}) : D, n[18] = _, n[19] = D, n[20] = t, n[21] = O) : O = n[21], O;
}
// src/components/ThemedSelect/ThemedSelect.tsx
function pe(t) {
	let n = e(66), { value: i, size: s, options: c, onChange: l, disabled: m, fullWidth: h, showCheckmark: g, className: _, triggerClassName: v, menuClassName: y, optionClassName: b, id: x, error: S } = t, C = s === void 0 ? "standard" : s, w = m !== void 0 && m, T = h !== void 0 && h, E = g !== void 0 && g, D = a(void 0), O = a(null), k = a(null), A = a(!1), [j, M] = o(!1), N;
	if (n[0] !== c || n[1] !== i) {
		let e;
		n[3] === i ? e = n[4] : (e = (e) => e.value === i, n[3] = i, n[4] = e), N = c.findIndex(e), n[0] = c, n[1] = i, n[2] = N;
	} else N = n[2];
	let P = Math.max(N, 0), [F, I] = o(P), L = c[P], R, z;
	n[5] === j ? (R = n[6], z = n[7]) : (R = () => {
		if (!j || typeof document > "u") return;
		let e = (e) => {
			let t = e.target;
			D.current && t && !D.current.contains(t) && M(!1);
		};
		return document.addEventListener("mousedown", e, !0), () => {
			document.removeEventListener("mousedown", e, !0);
		};
	}, z = [j], n[5] = j, n[6] = R, n[7] = z), r(R, z);
	let B, V;
	n[8] !== F || n[9] !== j ? (B = () => {
		if (!A.current || !j) return;
		A.current = !1;
		let e = k.current, t = e?.children.item(F);
		if (!(t instanceof HTMLElement) || e === null) return;
		let n = t.getBoundingClientRect(), r = e.getBoundingClientRect();
		n.top < r.top && (e.scrollTop += n.top - r.top), n.bottom > r.bottom && (e.scrollTop += n.bottom - r.bottom);
	}, V = [F, j], n[8] = F, n[9] = j, n[10] = B, n[11] = V) : (B = n[10], V = n[11]), r(B, V);
	let H;
	n[12] === j ? H = n[13] : (H = (e) => {
		j && e.key === "Escape" && (e.preventDefault(), e.stopPropagation(), M(!1), O.current?.focus());
	}, n[12] = j, n[13] = H);
	let U = H, ee;
	n[14] === c.length ? ee = n[15] : (ee = (e) => {
		c.length !== 0 && I((t) => (t + e + c.length) % c.length);
	}, n[14] = c.length, n[15] = ee);
	let W = ee, te;
	n[16] !== F || n[17] !== w || n[18] !== U || n[19] !== W || n[20] !== l || n[21] !== j || n[22] !== c || n[23] !== P ? (te = (e) => {
		if (!(w || c.length === 0)) {
			if (e.key === "Escape") U(e);
			else if (e.key === "ArrowDown" || e.key === "ArrowUp") e.preventDefault(), A.current = !0, j ? W(e.key === "ArrowDown" ? 1 : -1) : (I(P), M(!0));
			else if (e.key === "Enter") {
				if (e.preventDefault(), !j) A.current = !0, I(P), M(!0);
				else {
					let e = c[F];
					e && !e.disabled && (l(e.value), M(!1));
				}
			}
		}
	}, n[16] = F, n[17] = w, n[18] = U, n[19] = W, n[20] = l, n[21] = j, n[22] = c, n[23] = P, n[24] = te) : te = n[24];
	let ne = te, G;
	n[25] === Symbol.for("react.memo_cache_sentinel") ? (G = (e) => {
		D.current = e ?? void 0;
	}, n[25] = G) : G = n[25];
	let re = C === "small" && "dsh-select-sm", K = T && "dsh-select-full", q;
	n[26] !== _ || n[27] !== re || n[28] !== K ? (q = p(ie, "dsh-select", "ar-themed-select", re, K, _), n[26] = _, n[27] = re, n[28] = K, n[29] = q) : q = n[29];
	let ae = S ? !0 : void 0, J;
	n[30] === v ? J = n[31] : (J = p("dsh-select-trigger", "ar-themed-select-trigger", v), n[30] = v, n[31] = J);
	let Y;
	n[32] !== w || n[33] !== P ? (Y = () => {
		w || (I(P), M(me));
	}, n[32] = w, n[33] = P, n[34] = Y) : Y = n[34];
	let oe = L?.label ?? "", se;
	n[35] === oe ? se = n[36] : (se = /* @__PURE__ */ u("span", {
		className: "dsh-select-label",
		children: oe
	}), n[35] = oe, n[36] = se);
	let ce = j ? "m6 15 6-6 6 6" : "m6 9 6 6 6-6", X;
	n[37] === ce ? X = n[38] : (X = /* @__PURE__ */ u("svg", {
		width: 14,
		height: 14,
		viewBox: "0 0 24 24",
		fill: "none",
		stroke: "currentColor",
		strokeWidth: 2,
		strokeLinecap: "round",
		strokeLinejoin: "round",
		children: /* @__PURE__ */ u("path", { d: ce })
	}), n[37] = ce, n[38] = X);
	let Z;
	n[39] !== w || n[40] !== ne || n[41] !== x || n[42] !== ae || n[43] !== J || n[44] !== Y || n[45] !== se || n[46] !== X ? (Z = /* @__PURE__ */ d("button", {
		ref: O,
		type: "button",
		id: x,
		"data-invalid": ae,
		"data-testid": f.Common.SelectTrigger,
		className: J,
		disabled: w,
		onKeyDown: ne,
		onClick: Y,
		children: [se, X]
	}), n[39] = w, n[40] = ne, n[41] = x, n[42] = ae, n[43] = J, n[44] = Y, n[45] = se, n[46] = X, n[47] = Z) : Z = n[47];
	let Q;
	n[48] !== F || n[49] !== U || n[50] !== y || n[51] !== l || n[52] !== j || n[53] !== b || n[54] !== c || n[55] !== P || n[56] !== E ? (Q = j ? /* @__PURE__ */ u("div", {
		ref: k,
		"data-testid": f.Common.SelectMenu,
		className: p("dsh-select-menu", "ar-themed-select-menu", y),
		children: c.map((e, t) => {
			let n = t === P, r = t === F;
			return /* @__PURE__ */ d("button", {
				type: "button",
				"data-testid": f.Common.SelectOption,
				disabled: e.disabled,
				className: p("dsh-select-option", (r || n) && "active", b),
				onKeyDown: U,
				onMouseEnter: () => I(t),
				onClick: () => {
					e.disabled || (l(e.value), M(!1));
				},
				children: [/* @__PURE__ */ u("span", { children: e.label }), E && n ? /* @__PURE__ */ u("span", { children: "✓" }) : void 0]
			}, e.value);
		})
	}) : void 0, n[48] = F, n[49] = U, n[50] = y, n[51] = l, n[52] = j, n[53] = b, n[54] = c, n[55] = P, n[56] = E, n[57] = Q) : Q = n[57];
	let $;
	n[58] === S ? $ = n[59] : ($ = /* @__PURE__ */ u(de, { error: S }), n[58] = S, n[59] = $);
	let le;
	return n[60] !== C || n[61] !== q || n[62] !== Z || n[63] !== Q || n[64] !== $ ? (le = /* @__PURE__ */ d("div", {
		ref: G,
		className: q,
		"data-size": C,
		children: [
			Z,
			Q,
			$
		]
	}), n[60] = C, n[61] = q, n[62] = Z, n[63] = Q, n[64] = $, n[65] = le) : le = n[65], le;
}
function me(e) {
	return !e;
}
// src/constants/delay.ts
var he = {
	AnimationShort: 180,
	Animation: 300,
	AutocompleteSearch: 300,
	PollingDefault: 3e3
};
// src/hooks/useDshThemeRevision.ts
function ge() {
	return s(U, H, H);
}
// src/hooks/useEffectiveTheme.ts
var _e = ".dsh-core-root, .ar-root, .ar-settings-root";
function ve(e) {
	let t = /rgba?\((\d+)\D+(\d+)\D+(\d+)(?:\D+([\d.]+))?\)/i.exec(e);
	if (t?.[1] && t[2] && t[3]) return {
		r: Number(t[1]),
		g: Number(t[2]),
		b: Number(t[3]),
		a: t[4] === void 0 ? 1 : Number(t[4])
	};
}
function ye({ r: e, g: t, b: n }) {
	return .2126 * e + .7152 * t + .0722 * n;
}
function be(e, t = _e) {
	if (typeof document > "u") return "dark";
	let n = [];
	for (let r = e?.parentElement; r; r = r.parentElement) !r.matches(t) && r.matches("[data-theme], [data-color-scheme], .dark, .light") && n.push(r);
	document.documentElement && n.push(document.documentElement), document.body && n.push(document.body);
	for (let e of n) {
		let t = (e.getAttribute?.("data-theme") || e.getAttribute?.("data-color-scheme") || e.getAttribute?.("data-mode") || "").toLowerCase();
		if (t === "light" || t === "dark") return t;
		if (e.classList?.contains("light")) return "light";
		if (e.classList?.contains("dark")) return "dark";
		let n = typeof getComputedStyle == "function" ? getComputedStyle(e).colorScheme : "";
		if (n === "light" || n === "dark") return n;
	}
	let r = e?.parentElement || document.body;
	if (r && typeof getComputedStyle == "function") {
		for (let e = r; e; e = e.parentElement) {
			let t = ve(getComputedStyle(e).backgroundColor);
			if (t && t.a > .2) return ye(t) > 140 ? "light" : "dark";
		}
		if (document.body) {
			let e = ve(getComputedStyle(document.body).color);
			if (e) return ye(e) < 100 ? "light" : "dark";
		}
	}
	return typeof window < "u" && window.matchMedia?.("(prefers-color-scheme: light)")?.matches ? "light" : "dark";
}
function xe(t, n) {
	let i = e(8), a = t === void 0 ? "auto" : t, s;
	i[0] === a ? s = i[1] : (s = a !== "auto" && a.trim() !== "" ? W(a).id : void 0, i[0] = a, i[1] = s);
	let c = s, l;
	i[2] === c ? l = i[3] : (l = () => c ?? be(), i[2] = c, i[3] = l);
	let [u, d] = o(l), f, p;
	return i[4] !== c || i[5] !== n ? (f = () => {
		if (c) return;
		let e = () => {
			d(be(n?.current ?? void 0));
		}, t = typeof MutationObserver > "u" ? void 0 : new MutationObserver(e);
		if (typeof document < "u") for (let e of [document.documentElement, document.body].filter(Boolean)) t?.observe(e, {
			attributes: !0,
			attributeFilter: [
				"class",
				"style",
				"data-theme",
				"data-color-scheme",
				"data-mode"
			]
		});
		let r = typeof window < "u" ? window.matchMedia?.("(prefers-color-scheme: light)") : void 0;
		return r?.addEventListener?.("change", e), queueMicrotask(e), () => {
			t?.disconnect(), r?.removeEventListener?.("change", e);
		};
	}, p = [c, n], i[4] = c, i[5] = n, i[6] = f, i[7] = p) : (f = i[6], p = i[7]), r(f, p), c ?? u;
}
// src/hooks/useLocalePreference.ts
function Se(e, t) {
	return e === "ru" || e === "en" ? e : String(t || (typeof document < "u" ? document.documentElement?.lang : "") || "").toLowerCase().startsWith("ru") ? "ru" : "en";
}
function Ce(e, t) {
	try {
		let n = (t ?? (typeof localStorage < "u" ? localStorage : void 0))?.getItem(e);
		return n === "ru" || n === "en" ? n : void 0;
	} catch {
		return;
	}
}
function we(e, t, n) {
	if (t === "ru" || t === "en") try {
		(n ?? (typeof localStorage < "u" ? localStorage : void 0))?.setItem(e, t);
	} catch {}
}
// src/utils/hostSanitizer.ts
function Te(e) {
	if (typeof e != "string") return "";
	let t = e.trim();
	if (t === "") return "";
	if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(t)) try {
		return new URL(t).hostname.toLowerCase();
	} catch {
		t = t.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, "");
	}
	if (t = t.split("/")[0] ?? t, t.includes(":")) {
		let e = t.startsWith("[") ? t : `[${t}]`;
		try {
			let t = new URL(`http://${e}`).hostname;
			if (t.includes(":")) return t.toLowerCase();
		} catch {}
	}
	let n = t.indexOf(":");
	return n > 0 && !t.startsWith("[") ? t.slice(0, n).toLowerCase() : t.toLowerCase();
}
function Ee(e) {
	if (typeof e != "string") return null;
	let t = e.trim();
	if (!t) return null;
	try {
		let e = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(t) ? t : `https://${t}`, n = new URL(e);
		return n.host ? n.host.toLowerCase() : null;
	} catch {
		return null;
	}
}
export { b as Button, C as Checkbox, Z as CircularProgress, T as CloseIcon, w as CodeDisclosure, x as CollectionAddButton, he as Delay, S as IconButton, E as InfoIcon, Q as LinearProgress, N as Modal, se as Notification, ce as Popover, A as ProgressBar, $ as RadioCardGroup, D as RefreshIcon, O as SettingsIcon, j as Skeleton, M as Spinner, le as SwitchControl, ue as Tabs, f as TestId, fe as TextField, pe as ThemedSelect, y as Tooltip, k as TrashIcon, K as buildCoreThemeStyles, G as buildThemeCssVariables, ie as coreStyleScopeClass, p as cx, L as darkThemeTokens, be as detectHostTheme, Y as ensureCoreStyles, Ee as extractHost, W as getDshTheme, H as getDshThemeRevision, R as lightThemeTokens, te as listDshThemes, we as persistLocale, Ce as readSavedLocale, ee as registerDshTheme, Se as resolveDshLocale, Te as sanitizeHostInput, U as subscribeDshThemeChanges, ge as useDshThemeRevision, xe as useEffectiveTheme };
