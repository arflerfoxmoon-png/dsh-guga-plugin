window.__ModuleLoader__.load({
	id: "dsh-guga-plugin",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");
		let react_dom = require("react-dom");
		let react_jsx_runtime = require("react/jsx-runtime");
		// src/client/prediction.tsx
		let enabled = false;
		let revision = 0;
		let pending$1;
		const subscribers = /* @__PURE__ */ new Set();
		const headers = {
			"x-dsh-guga": "1",
			accept: "application/json"
		};
		function publishPrediction(value) {
			revision++;
			enabled = value;
			for (const update of subscribers) update();
		}
		function readPreference() {
			if (pending$1) return;
			const before = revision;
			pending$1 = fetch("/guga/prediction", {
				headers,
				credentials: "same-origin",
				redirect: "error",
				cache: "no-store"
			}).then(async (response) => {
				const body = response.ok ? await response.json() : null;
				if (revision === before) publishPrediction(body?.enabled === true);
			}).catch(() => {
				if (revision === before) publishPrediction(false);
			}).finally(() => {
				pending$1 = void 0;
			});
		}
		function subscribe(update) {
			if (!subscribers.size) {
				readPreference();
				window.addEventListener("focus", readPreference);
			}
			subscribers.add(update);
			return () => {
				subscribers.delete(update);
				if (!subscribers.size) window.removeEventListener("focus", readPreference);
			};
		}
		function emptyRevision(s) {
			return !s.draft && !s.claim && s.phase === "plain" && s.attachmentIds?.length === 0 && s.occurrences?.length === 0 && s.queue?.length === 0 ? s.draftRev : -1;
		}
		function submissionsSettled(s) {
			return s.inbox ? s.inbox.hasUnsettled === false : s.pendingSubmissions?.length === 0;
		}
		function PredictionOverlay(props) {
			return props.useSession && typeof props.useInput === "function" && typeof props.inputActions?.captureInsertion === "function" && typeof props.inputActions?.insertText === "function" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ActiveOverlay, {
				...props,
				useSession: props.useSession
			}) : null;
		}
		function ActiveOverlay({ useSession, useInput, inputActions, directory }) {
			const anchor = (0, react.useRef)(null);
			const active = (0, react.useSyncExternalStore)(subscribe, () => enabled);
			const sessionId = useSession((s) => s.sessionId);
			const running = useSession((s) => s.running);
			const available = useSession((s) => !s.subagent && !s.removed && s.openState === "open" && !s.promptError && !s.lastAgentError && submissionsSettled(s));
			const draftRev = useInput(emptyRevision);
			const selection = (0, react.useSyncExternalStore)((fn) => directory.subscribe(fn), () => directory.getSnapshot().current);
			const provider = selection?.provider;
			const model = selection?.model;
			const previous = (0, react.useRef)(null);
			const [ghost, setGhost] = (0, react.useState)();
			(0, react.useEffect)(() => {
				const was = previous.current;
				previous.current = running && active ? {
					sessionId,
					provider,
					model
				} : null;
				setGhost(void 0);
				if (!was || running || !active || !available || draftRev < 0 || !provider || !model || was.sessionId !== sessionId || was.provider !== provider || was.model !== model) return;
				const card = anchor.current?.closest("[data-composer-card]");
				const editor = card?.querySelector("[data-input-scroll] [role=\"textbox\"][contenteditable=\"true\"]");
				if (!card || !editor || !card.getClientRects().length || document.hidden) return;
				const abort = new AbortController();
				const { signal } = abort;
				const clear = () => {
					abort.abort();
					setGhost(void 0);
				};
				const matches = () => {
					const current = directory.getSnapshot().current;
					return enabled && !signal.aborted && !document.hidden && editor.isConnected && current?.provider === provider && current.model === model && editor.textContent === "" && editor.contentEditable === "true" && editor.getAttribute("aria-disabled") !== "true";
				};
				document.addEventListener("visibilitychange", clear, { signal });
				editor.addEventListener("compositionstart", clear, { signal });
				editor.addEventListener("beforeinput", clear, { signal });
				editor.addEventListener("paste", clear, { signal });
				const timer = window.setTimeout(async () => {
					if (!matches()) return;
					try {
						const response = await fetch("/guga/predict", {
							method: "POST",
							credentials: "same-origin",
							redirect: "error",
							cache: "no-store",
							signal,
							headers: {
								...headers,
								"content-type": "application/json"
							},
							body: JSON.stringify({
								sessionId,
								provider,
								model
							})
						});
						if (!response.ok) return;
						const { text } = await response.json();
						const host = card.querySelector("[data-composer-placeholder]");
						if (matches() && host && typeof text === "string" && text.trim() && text.length <= 180) setGhost({
							host,
							editor,
							text,
							draftRev
						});
					} catch {}
				}, 350);
				return () => {
					window.clearTimeout(timer);
					abort.abort();
				};
			}, [
				active,
				sessionId,
				running,
				available,
				draftRev,
				provider,
				model,
				directory
			]);
			function accept(item) {
				if (!enabled || running || !available || item.draftRev !== draftRev || !item.editor.isConnected || item.editor.textContent !== "" || !item.host.isConnected || !item.editor.isContentEditable) return false;
				const span = inputActions.captureInsertion();
				if (span.draftRev !== draftRev || span.start !== 0 || span.end !== 0) return false;
				const inserted = inputActions.insertText(item.text, span);
				if (inserted) {
					item.editor.focus({ preventScroll: true });
					setGhost(void 0);
				}
				return inserted;
			}
			(0, react.useEffect)(() => {
				if (!ghost) return;
				const { editor } = ghost;
				const key = (e) => {
					if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || e.repeat || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || document.activeElement !== editor) return;
					if (e.key === "Escape") setGhost(void 0);
					else if (e.key !== "Tab" || !accept(ghost)) return;
					e.preventDefault();
					e.stopPropagation();
				};
				editor.addEventListener("keydown", key);
				return () => editor.removeEventListener("keydown", key);
			}, [
				ghost,
				inputActions,
				draftRev,
				active,
				running,
				available
			]);
			const visible = ghost && active && !running && available && draftRev === ghost.draftRev;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				hidden: true,
				ref: anchor
			}), visible && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
				className: "guga-prediction-announcement",
				role: "status",
				children: ["预测输入，按 Tab 采用，Esc 忽略。", ghost.text]
			}), (0, react_dom.createPortal)(/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
				className: "guga-prediction",
				title: ghost.text,
				onPointerDown: (e) => e.preventDefault(),
				onClick: (e) => {
					e.stopPropagation();
					accept(ghost);
				},
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: ghost.text }), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("kbd", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: "guga-tab",
					children: "⇥ Tab"
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: "guga-tap",
					children: "采用"
				})] })]
			}), ghost.host)] })] });
		}
		// src/client/refresh-models.ts
		let pending;
		function refreshModels() {
			return pending ??= fetch("/guga/refreshModels", {
				method: "POST",
				credentials: "same-origin",
				redirect: "error",
				headers: {
					"x-dsh-guga": "1",
					accept: "application/json"
				}
			}).catch(() => {
				throw new Error("网络连接失败，请稍后重试。");
			}).then(async (response) => {
				if (response.status === 401 || response.status === 403) throw new Error("请在设置中重新连接咕嘎账户。");
				if (!response.ok || (await response.json().catch(() => null))?.ok !== true) throw new Error("刷新失败，请稍后重试。");
			}).finally(() => {
				pending = void 0;
			});
		}
		// src/client/theme.ts
		function readTheme() {
			if (typeof window === "undefined") return "light";
			for (const node of [document.body, document.documentElement]) {
				if (node?.dataset.theme === "dark" || node?.dataset.theme === "light") return node.dataset.theme;
				if (node?.classList.contains("dark")) return "dark";
				if (node?.classList.contains("light")) return "light";
			}
			return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
		}
		function useTheme() {
			const [theme, setTheme] = (0, react.useState)(readTheme);
			(0, react.useEffect)(() => {
				const update = () => setTheme(readTheme());
				const media = window.matchMedia("(prefers-color-scheme: dark)");
				const observer = new MutationObserver(update);
				for (const node of [document.documentElement, document.body]) observer.observe(node, {
					attributes: true,
					attributeFilter: ["class", "data-theme"]
				});
				media.addEventListener("change", update);
				update();
				return () => {
					observer.disconnect();
					media.removeEventListener("change", update);
				};
			}, []);
			return theme;
		}
		// src/protocol.ts
		const PROVIDER = "guga";
		const DISPLAY_NAME = "咕嘎 API";
		const number = (value) => value.toLocaleString("zh-CN");
		const money = (value, digits = 2) => `¥${value.toFixed(digits)}`;
		const modelFamily = (name) => name.toLowerCase().split("/").at(-1) ?? "";
		function splitRoute(id) {
			const split = id.indexOf("::");
			return split < 0 ? {
				group: "",
				model: id
			} : {
				group: id.slice(0, split),
				model: id.slice(split + 2)
			};
		}
		// src/client/components.tsx
		function Heading({ english, title, children }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "guga-heading",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "guga-eyebrow",
					children: ["// ", english]
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", { children: title })] }), children]
			});
		}
		function Emblem({ size = 16 }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
				"aria-hidden": "true",
				viewBox: "0 0 40 40",
				width: size,
				height: size,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
					fill: "currentColor",
					fillRule: "evenodd",
					d: "M2 2h36v28l-8 8H2z M11 10h19v5H15v10h10v-4h-5v-4h10v10l-4 4H10V12z"
				})
			});
		}
		function Metrics({ items, large = false }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dl", {
				className: large ? "guga-metrics guga-metrics-large" : "guga-metrics",
				children: items.map(([label, value]) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", { children: label }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", {
					className: "guga-num",
					children: value
				})] }, label))
			});
		}
		const valueMoney = (value) => value === void 0 ? "—" : money(value);
		const valueNumber = (value) => value === void 0 ? "—" : number(value);
		function PassStrip({ pass }) {
			const inactive = pass.status === "stopped" ? "已停用" : pass.status === "expired" ? "已过期" : void 0;
			const ratio = pass.remaining !== void 0 && pass.total !== void 0 && pass.total > 0 ? Math.min(100, Math.max(0, pass.remaining / pass.total * 100)) : void 0;
			const format = !pass.meter || pass.meter === "base_quota" ? money : number;
			const unit = pass.meter === "images" ? " 标准张" : pass.meter === "requests" ? " 次" : "";
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "guga-pass",
				"data-inactive": !!inactive,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "guga-pass-info",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("strong", { children: pass.name }), pass.expiry && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("small", { children: [pass.expiry, " 到期"] })]
				}), inactive ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("small", { children: inactive }) : pass.remaining !== void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "guga-pass-balance",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [
						"剩余 ",
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
							className: "guga-num",
							children: [format(pass.remaining), pass.total !== void 0 && " / " + format(pass.total)]
						}),
						unit
					] }), ratio !== void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("progress", {
						value: ratio,
						max: 100,
						"aria-label": pass.name + "剩余额度"
					})]
				}) : pass.total !== void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("small", { children: [
					"总额 ",
					format(pass.total),
					unit
				] })]
			});
		}
		// src/client/assets/guga-logo-h-green.svg
		var guga_logo_h_green_default = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyMDM2IiBoZWlnaHQ9IjUxMiIgdmlld0JveD0iMCAwIDIwMzYgNTEyIj48dGl0bGU+5ZKV5ZKV5ZiO5ZiOIEFQSSDCtyBTaWduYWwgR3JlZW48L3RpdGxlPjxkZXNjPk9yaWdpbmFsIGJyYW5kIGdlb21ldHJ5IHdpdGggIzAwZmZhMiBhY2NlbnQ7IG5ldXRyYWwgY29sb3JzIGFuZCBhbHBoYSBhcmUgcHJlc2VydmVkLjwvZGVzYz48ZGVmcz48ZmlsdGVyIGlkPSJncmVlbiIgY29sb3ItaW50ZXJwb2xhdGlvbi1maWx0ZXJzPSJzUkdCIiB4PSIwIiB5PSIwIiB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIj48ZmVDb2xvck1hdHJpeCB0eXBlPSJtYXRyaXgiIHZhbHVlcz0iLTAuMjUgMCAxLjI1IDAgMCAgMC4wODMzMzMzMzMzIDEgLTAuMDgzMzMzMzMzMyAwIDAgIDAuNTQ0MTE3NjQ3MSAwIDAuNDU1ODgyMzUyOSAwIDAgIDAgMCAwIDEgMCIvPjwvZmlsdGVyPjwvZGVmcz48aW1hZ2Ugd2lkdGg9IjIwMzYiIGhlaWdodD0iNTEyIiBocmVmPSJkYXRhOmltYWdlL3BuZztiYXNlNjQsaVZCT1J3MEtHZ29BQUFBTlNVaEVVZ0FBQi9RQUFBSUFDQVlBQUFDY2lGUmJBQUJacDBsRVFWUjRuTzM5ZDdpbFdVSG0vWDhQdEVwMDhKaHpEb0JwYk5Pb0tBaUtBeVpFQVVHaVlSU01yL3B6Wm5UVWVXZEdaOVJSRklHR2JxQWw1NXd6U2hJNFlJdmtJS2tKQWcwTjNYVHUrdjN4VkwvZE5GMVZaNSt6OTE0N2ZEN1h0YS9xcnRwN1AzZlZPblZXblhNL2E2MmRBQUFBQUFDQWRYQmtkQUFBWUxtdU5qb0FBQUFBQUFBQUFQQ3BGUG9BQUFBQUFBQUFzSUlVK2dBQUFBQUFBQUN3Z2hUNkFBQUFBQUFBQUxDQ0ZQb0FBQUFBQUFBQXNJSVUrZ0FBQUFBQUFBQ3dnaFQ2QUFBQUFBQUFBTENDRlBvQUFBQUFBQUFBc0lJVStnQUFBQUFBQUFDd2doVDZBQUFBQUFBQUFMQ0NGUG9BQUFBQUFBQUFzSUlVK2dBQUFBQUFBQUN3Z2hUNkFBQUFBQUFBQUxDQ0ZQb0FBQUFBQUFBQXNJSk9HaDBBMkQ1SHpqcjV4dFd2anM2eFRYWjI5MzU2ZEFZQXR0YU5NKzh2bTNrZkFBQUFZRU1vOUlFUnZxSzY5ZWdRQU1CU2ZFWG1mUUFBQUFBNEVGdnVBd0FBQUFBQUFNQUtVdWdEQUFBQUFBQUF3QXBTNkFNQUFBQUFBQURBQ2xMb0F3QUFBQUFBQU1BS1V1Z0RBQUFBQUFBQXdBcFM2QU1BQUFBQUFBREFDbExvQXdBQUFBQUFBTUFLVXVnREFBQUFBQUFBd0FvNjZjaFpKNTlVM1dWMEVKaXpaKzdzN3IxbmRBaUFGV1RlWnhNOXN6THZBd0FBQUFBYjU2VHFHdFdwbzRQQW5QM0hmR01mNEtxWTk5bEU1bjJBZzdsRzlRZWpRN0ExM2xmZGUzUUlBQUNBZFhQUzZBQUFBQURBRU5lb2ZuOTBDTGJHR2MybjBEKzl1dk1jM2dkZ21XNVJQV04wQ0FCZ1BWMXRkQUFBQUFBQUFOaFFINmllTXpvRUFMQytGUG9BQUFBQUFMQVlqNmd1SGgwQ0FGaGZDbjBBQUFBQUFGaU1oNDRPQUFDc040VStBQUFBQUFETTN4dXF2ZEVoQUlEMXB0QUhBQUFBQUlENWU4am9BQURBK2xQb0F3QUFBQURBZkIycEhqWTZCQUN3L2hUNkFBQUFBQUF3WDM5ZnZXdDBDQUJnL1NuMEFRQUFBQUJndm15M0R3RE1oVUlmQUFBQUFBRG01L3pxc2FOREFBQ2JRYUVQQUFBQUFBRHo4NVRxN05FaEFJRE5vTkFIQUFBQUFJRDVzZDArQURBM0NuMEFBQUFBQUppUEQxWFBIQjBDQU5nY0NuMEFBQUFBQUppUFIxVVhqUTRCQUd3T2hUNEFBQUFBQU15SDdmWUJnTGxTNkFNQUFBQUF3T0c5cGZySDBTRUFnTTJpMEFjQUFBQUFnTU43Nk9nQUFNRG1VZWdEQUFBQUFNRGhLZlFCZ0xsVDZBTUFBQUFBd09HOHBIcjc2QkFBd09aUjZBTUFBQUFBd09FOFpIUUFBR0F6S2ZRQkFBQUFBT0RnTHF3ZVBUb0VBTENaRlBvQUFBQUFBSEJ3VDZzK01qb0VBTENaRlBvQUFBQUFBSEJ3dHRzSEFCWkdvUThBQUFBQUFBZnprYVlWK2dBQUM2SFFCd0FBQUFDQWczbDBkZUhvRUFEQTVsTG9Bd0FBQUFEQXdkaHVId0JZS0lVK0FBQUFBQURNN2wrcmw0d09BUUJzTm9VK0FBQUFBQURNN3FHakF3QUFtMCtoRHdBQUFBQUFzMVBvQXdBTHA5QUhBQUFBQUlEWi9HUDE1dEVoQUlETnA5QUhBQUFBQUlEWldKMFBBQ3lGUWg4QUFBQUFBUGJ2b3VxUm8wTUFBTnRCb1E4QUFBQUFBUHYzek9wRG8wTUFBTnRCb1E4QUFBQUFBUHRudTMwQVlHa1UrZ0FBQUFBQXNEOW5WMDhlSFFJQTJCNG5qUTRBcStUSVdTZi9WWFdyMFRtMndIVkdCOWcyUjg0NitSMmpNM0JjejluWjNmdkYwU0ZnQzVuM2w4Tzh2M3p2R0IyQTQzcE9aZDRIZ1BYMTJPcjgwU0VBZ08yaDBJZFA5cm5WbDQ4T0FRdmc0M3ExdlhoMEFOaFM1bjAybFkvcjFXYmVCNEQxOXBEUkFRQ0E3V0xMZlFBWTY0THFpYU5EQUFCTFlkNEhnUFgycnVydlI0Y0FBTGFMUWg4QXhucm16dTdlMmFOREFBQkw4Y3ltYzNjQmdQWDBzT3JJNkJBQXdIWlI2QVBBV0k4Y0hRQUFXQnJ6UGdDc3Q0ZU9EZ0FBYkIrRlBnQ004NG5xS2FOREFBQkxZZDRIZ1BYMjZ1cjFvME1BQU50SG9ROEE0engxWjNmdjNORWhBSUNsZUdwbDNnZUE5ZldRMFFFQWdPMmswQWVBY1d5N0N3RGJ3N3dQQU92cmt1b1JvME1BQU50Sm9ROEFZM3lzZXNib0VBREFVcGozQVdDOVBhZjZ3T2dRQU1CMlV1Z0R3QmhQMnRuZE8zOTBDQUJnS1o1VW1mY0JZSDNaYmg4QUdFYWhEd0JqMkhZWEFMYUhlUjhBMXRjNTFSTkhod0FBdHBkQ0h3Q1c3NnltN2ZvQWdNMW4zZ2VBOWZhNDZoT2pRd0FBMjB1aER3REw5L2lkM2IyTFJvY0FBSmJpOFpWNUh3RFcxME5IQndBQXRwdENId0NXejdhN0FMQTl6UHNBc0w3ZVd6MS9kQWdBWUxzcDlBRmd1VDVRdlhCMENBQmdLY3o3QUxEZUhsWmRPam9FQUxEZEZQb0FzRnlQM2RuZHUyUjBDQUJnS1I1Ym1mY0JZSDNaYmg4QUdFNmhEd0RMWmR0ZEFOZ2U1bjBBV0YvL2ZQUUJBRENVUWg4QWx1YzkxVXRHaHdBQWxzSzhEd0RyN1NHakF3QUFsRUlmQUpicDBUdTdlMGRHaHdBQWx1TFJsWGtmQU5iVHBkWERSNGNBQUNpRlBnQXNrMjEzQVdCN21QY0JZSDA5djNydjZCQUFBS1hRQjRCbGVmdk83dDRyUjRjQUFKYmk3WlY1SHdEV2wrMzJBWUNWb2RBSGdPVjQxT2dBQU1EU21QY0JZSDE5b25yODZCQUFBSmRSNkFQQWN2akdQZ0JzRC9NK0FLeXZKMWJuakE0QkFIQVpoVDRBTE40YmQzYjN6aGdkQWdCWWlqZFc1bjBBV0YrMjJ3Y0FWc3BKb3dNQXdCWjQ1T2dBQU1EU21QZGhzZjVMOWI5SGg5Z2lWNnRlV1YxcmRKQU45eDFaRWI1SzNqdzZBQURBRlNuMEFXRHhiTHNMQU52RHZBK0w5YjZqRDVialcxTG1MOXJicWxlTkRnRUF3T3F5NVQ0QUxOWVpPN3Q3Ynh3ZEFnQllpak9hdHR3SDJCVGZQenJBRmxEbUF3QndYQXA5QUZnczIrNEN3UFl3N3dPYjVrYWpBMnlCVjQ0T0FBREFhbFBvQThCaTJYWVhBTGFIZVIvWU5Bcjl4VlBvQXdCd1hBcDlBRmljVit6czd2M3I2QkFBd0ZLOG9qTHZBNXZrNjZvdkdCMWl3MTFhdlhwMENBQUFWcHRDSHdBV3g3YTdBTEE5elB2QXByRTZmL0hlV0owek9nUUFBS3ROb1E4QWkzR2tlc3pvRUFEQVVwajNnVTMwL2FNRGJBSGI3UU1BY0VJS2ZRQllqQmZ2N082OVozUUlBR0FwWGx5Wjk0Rk5vOUJmUElVK0FBQW5wTkFIZ01WNDFPZ0FBTURTbVBlQlRmTWwxVmVNRHJFRlhqVTZBQUFBcTAraER3RHpkMG0yM1FXQWJXSGVCemFSMWZtTGQxRjF4dWdRQUFDc1BvVStBTXpmQzNaMjkvNXRkQWdBWUNsZVVKbjNnVTF6bzlFQnRzQnJxL05IaHdBQVlQVXA5QUZnL215N0N3RGJ3N3dQYkNJcjlCZnZsYU1EQUFDd0hoVDZBREJmRjFXUEh4MENBRmdLOHo2d2lUNjd1djdvRUZ2Z1ZhTURBQUN3SGs0YUhRQUFOc3l6ZDNiM3pob2RBZ0JZaW1kWDVuMFlZNmU2OXVnUUcrcG1UWCsrTE5icnErdU1Ec0crblZzZEdSMENBTmhPQ24wQW1DL2I3Z0xBOWpEdnd6aGZYTDE3ZEFnNGhKZU1Ec0JNdnJaNjYrZ1FBTUIyc3VVK0FNelArZFVUUjRjQUFKYkN2QThBQUFBc25FSWZBT2JuR1R1N2V4OGZIUUlBV0lwblZPWjlBQUFBWUtGc3VYODR2MW85YjBuWGVzT1NyZ1BBd1QxeWRBQVd5cndQd0JXWjl6ZmJyYXNueittOUxwclQrd0FBQUxDRkZQcUhjK2JPN3Q0YmwzR2hJMmVkdkl6TEFIQnc1MVpQSFIyQ2hUcXpXc3E4RDhES00rOXZ2a3VyaTBlSEFBQUFBRnZ1QThCOFBHVm5kKzhUbzBNQUFFdnhsTXE4RHdBQUFDeWNRaDhBNXNPMnV3Q3dQY3o3QUFBQXdGSW85QUhnOE02dW5qazZCQUN3Rk9aOUFBQUFZR2tVK2dCd2VFL2MyZDI3WUhRSUFHQXBubGlaOXdFQUFJQ2xVT2dEd09IWmRoY0F0b2Q1SHdBQUFGZ2FoVDRBSE02SHErZU9EZ0VBTElWNUh3QUFBRmdxaFQ0QUhNN2pkbmIzTGg0ZEFnQllpc2RWNW4wQUFBQmdhUlQ2QUhBNHR0MEZnTzFoM2djQUFBQ1dTcUVQQUFmMy91cEZvME1BQUV0aDNnY0FBQUNXVHFFUEFBZjNtSjNkdlV0SGh3QUFsdUl4bFhrZkFBQUFXQ3FGUGdBY25HMTNBV0I3bVBjQkFBQ0FwVlBvQThEQnZLdDYyZWdRQU1CU21QY0JBQUNBSVJUNkFIQXdqOTdaM1RzeU9nUUFzQlNQcnN6N0FBQUF3TklwOUFIZ1lHeTdDd0Ridzd3UEFBQUFES0hRQjREWnZYVm5kMjl2ZEFnQVlDbmVXcG4zQVFBQWdDRVUrZ0F3dTBlTkRnQUFMSTE1SHdBQUFCaEdvUThBcy9PTmZRRFlIdVo5QUFBQVlCaUZQZ0RNNXZVN3UzdXZIUjBDQUZpSzExZm1mUUFBQUdBWWhUNEF6T2FSb3dNQUFFdGozZ2NBQUFDR1V1Z0R3R3hzdXdzQTI4TzhEd0FBQUF5bDBBZUEvWHZOenU3ZW0wZUhBQUNXNGpXVmVSOEFBQUFZU3FFUEFQdG4yMTBBMkI3bWZRQUFBR0E0aFQ0QTdOK2pSd2NBQUpiR3ZBOEFBQUFNcDlBSGdQMTUrYzd1M2p0R2h3QUFsdUxsMVR0R2h3QUFBQUJRNkFQQS90aDJGd0MyaDNrZkFBQUFXQWtLZlFBNHNVdXJ4NHdPQVFBc2hYa2ZBQUFBV0JrS2ZRQTRzWC9ZMmQxNzcrZ1FBTUJTL0VObDNnY0FBQUJXZ2tJZkFFN3NVYU1EQUFCTFk5NEhBQUFBVm9aQ0h3Q083K0xxc2FOREFBQkxZZDRIQUFBQVZvcENId0NPNy9rN3Uzc2ZIQjBDQUZpSzUxZm1mUUFBQUdCbEtQUUI0UGhzdXdzQTI4TzhEd0FBQUt3VWhUNEFITnVGMWVOSGh3QUFsc0s4RHdBQUFLd2NoVDRBSE51emRuYjNQam82QkFDd0ZNK3FQam82QkFBQUFNQVZLZlFCNE5oc3V3c0EyOE84RHdBQUFLd2NoVDRBWExYenFpZU5EZ0VBTElWNUh3QUFBRmhKSjQwT0FLdGtaM2Z2NTZxZkc1MWoweDA1NitTN1ZBOGFuV09iN096dTdZek9BTENDelB2TGNaZk0rOHRtM2djQUFBRFlFRmJvQXdBQUFBQUFBTUFLVXVnREFBQUFBQUFBd0FwUzZBTUFBQUFBQUFEQUNsTG9Bd0FBQUFBQUFNQUtVdWdEQUFBQUFBQUF3QW82YVhRQUFBQUFBR0NZTzQ0T3dFSThaSFFBQUFEbVE2RVBBQUFBQU52cm9hTURzQkFLZlFDQURXSExmUUFBQUFBQUFBQllRUXA5QUFBQUFBQUFBRmhCQ24wQUFBQUFBQUFBV0VFS2ZRQUFBQUFBQUFCWVFRcDlBQUFBQUFBQUFGaEJDbjBBQUFBQUFBQUFXRUVLZlFBQUFBQUFBQUJZUVFwOUFBQUFBQUFBQUZoQkNuMEFBQUFBQUFBQVdFRUtmUUFBQUFBQUFBQllRUXA5QUFBQUFBQUFBRmhCQ24wQUFBQUFBQUFBV0VFbmpRNEFBQUFBQUF6enlORUJBQUNBWTFQb0F3QUFBTUQydXUzb0FBQUF3TEhaY2g4QUFBQUFBQUFBVnBCQ0h3QUFBQUFBQUFCV2tFSWZBQUFBQUFBQUFGYVFRaDhBQUFBQUFBQUFWcEJDSHdBQUFBQUFBQUJXa0VJZkFBQUFBR0J6N0kwT0FBREEvQ2owQVFBQUFBQTJ4K21qQXdBQU1EOEtmUUFBQUFDQXpYQmg5ZkRSSVFBQW1CK0ZQZ0FBQUFEQVpuaHlkZGJvRUFBQXpJOUNId0FBQUFCZ001dytPZ0FBQVBPbDBBY0FBQUFBV0gvdnE1NDVPZ1FBQVBPbDBBY0FBQUFBV0g4UHJTNFpIUUlBZ1BsUzZBTUFBQUFBckwvVFJ3Y0FBR0QrRlBvQUFBQUFBT3Z0RmRYclI0Y0FBR0QrRlBvQUFBQUFBT3Z0OU5FQkFBQllESVUrQUFBQUFNRDZ1cUI2NU9nUUFBQXNoa0lmQUFBQUFHQjlQYkg2eU9nUUFBQXNoa0lmQUFBQUFHQjluVDQ2QUFBQWk2UFFCd0FBQUFCWVQrK3Ruak02QkFBQWk2UFFCd0FBQUFCWVR3K3VMaGtkQWdDQXhWSG9Bd0FBQUFDc3A5TkhCd0FBWUxFVStnQUFBQUFBNitmbDFadEdod0FBWUxFVStnQUFBQUFBNitkQm93TUFBTEI0Q24wQUFBQUFnUFZ5ZnZXbzBTRUFBRmc4aFQ0QUFBQUF3SHA1UW5YMjZCQUFBQ3llUWg4QUFBQUFZTDNZYmg4QVlFc285QUVBQUFBQTFzZDdxdWVORGdFQXdISW85QUVBQUFBQTFzZURxMHRIaHdBQVlEa1UrZ0FBQUFBQTYrUDAwUUVBQUZnZWhUNEFBQUFBd0hwNFNmV1cwU0VBQUZnZWhUNEFBQUFBd0hvNGZYUUFBQUNXUzZFUEFBQUFBTEQ2enFzZVBUb0VBQURMZGRMb0FBQUFBQURBTUR1akF3QUFBTWRtaFQ0QUFBQUFBQUFBckNDRlBnQUFBQUFBQUFDc0lJVStBQUFBQUFBQUFLd2doVDRBQUFBQUFBQUFyQ0NGUGdBQUFBQUFBQUNzSUlVK0FBQUFBQUFBQUt3Z2hUNEFBQUFBQUFBQXJDQ0ZQZ0FBQUFBQUFBQ3NJSVUrQUFBQUFBQUFBS3dnaFQ0QUFBQUFBQUFBckNDRlBnQUFBQUFBQUFDc0lJVStBQUFBQUFBQUFLeWdrMFlIQUFBQUFBQ0dlZVRvQUFBQXdMRXA5QUVBQUFCZ2U5MTJkQUFBQU9EWWJMa1BBQUFBQUFBQUFDdElvUThBQUFBQUFBQUFLMGloRHdBQUFBQUFBQUFyU0tFUEFBQUFBQUFBQUN0SW9ROEFBQUFBQUFBQUsraWswUUZnbFIwNTYrVGJqYzZ3b2I1cmRJQnQ0Mk41WWQ2OXM3djNrdEVoZ0xueHVYSXh6UHZMNTJONU1kNWRtZmNCV0FkNzFjbWpRd0FBTUI4S2ZUaStSNHdPQUhQaVkza3hIcGR2N01NbThibVNUZUZqZVRITSt3Q3NpOU5UNkFNQWJBeGI3Z01BQUFBQWJJWUxxNGVQRGdFQXdQd285QUVBQUFBQU5zT1RxN05HaHdBQVlINFUrZ0FBQUFBQW0rSDAwUUVBQUpndmhUNEFBQUFBd1BwN1gvWE0wU0VBQUpndmhUNEFBQUFBd1BwN2FIWEo2QkFBQU15WFFoOEFBQUFBWVAyZFBqb0FBQUR6cDlBSEFBQUFBRmh2cjZoZVB6b0VBQUR6cDlBSEFBQUFBRmh2cDQ4T0FBREFZaWowQVFBQUFBRFcxd1hWSTBlSEFBQmdNUlQ2QUFBQUFBRHI2NG5WUjBhSEFBQmdNUlQ2QUFBQUFBRHI2L1RSQVFBQVdCeUZQZ0FBQUFEQWVucHY5WnpSSVFBQVdCeUZQZ0FBQUFEQWVucHdkY25vRUFBQUxJNUNId0FBQUFCZ1BaMCtPZ0FBQUl1bDBBY0FBQUFBV0Q4dnI5NDBPZ1FBQUl1bDBBY0FBQUFBV0Q4UEdoMEFBSURGVStnREFBQUFBS3lYODZ0SGpRNEJBTURpS2ZRQkFBQUFBTmJMRTZxelI0Y0FBR0R4RlBvQUFBQUFBT3ZGZHZzQUFGdENvUThBQUFBQXNEN2VVejF2ZEFnQUFKWkRvUThBQUFBQXNENGVYRjA2T2dRQUFNdHgwdWdBQUFBQUFBRHMyK21qQXdCemNaUHFoYU5EWElVWFZqOHdPc1FXMmhrZFlFVmNyZnIwNnRPdThPTm5WSjlaZlZaMXZhTS9mbGIxdWRXWEhuMTh5ZEhITlphZWVQT3MwOGZpa2RFQmxrV2hEd0FBQUFDd0hsNVN2V1YwQ09EUTNsSzlhSFNJWTdodkNuM0d1YlE2LytqaklENi91bjUxZ3l2OCtJM1Y1ODBsSFF5aTBBY0FBQUFBV0Erbmp3NEF6TVZwcmU3SzBpZFUvNVlDbFBYMGdhT1BGMTdwNTcrOCt1NHJQUDU5MDhwL1dBc0tmUUFBQUFDQTFYZGU5ZWpSSVlCRHU2alZ2am5ud3VxQjFYOGVIUVRtNkoxSEg0ODYrdi9Yckc1YzNmem80eHZHeElMOVVlZ0RBQUFBd1BaYXAzTlNBVGJCazVwV3dLK3krMWUvbHptQ3pYVmU5WXlqajZvdnEzNjh1bDMxUGZuWVo4VmNiWFFBQUFBQUFBQ0FMWEhxNkFENzhLL1ZzMGFIZ0NWNlYvVzMxZmMxbGZ1L1hlME5UUVJYb05BSEFBQUFBQUJZdkhkVXp4MGRZcDlPR1IwQUJubFA5WmZWdDFjblY2ZFY1dzVOeE5aVDZBTUFBQUFBQUN6ZUE2cExSNGZZcDZkV1o0NE9BWU85dXZyRjZvdXJYNi9lUGpZTzIwcWhEd0FBQUFBQXNGaVhWQThhSFdJR2w3UWV4d1BBTXB4ZDNhdjYrdXBPMVJ2SHhtSGJLUFFCQUFBQUFBQVc2Mm10MzRyMzA1cUtmV0J5Y2ZXUTZvYlZiYW8zalkzRHRsRG9Bd0FBQUFBQUxOWTZyblkvczNySzZCQ3dnaTZ0SGxOOVk5TlcvR2VOamNPbVUrZ0RBQUFBQUFBc3pwblZNMGFIT0tCVFJnZUFGWFp4MDFiOFgxUGRNenRhc0NBS2ZRQUFBQUFBZ01WNVlPdGI5RDI3K3RmUklXREZmYVQ2cmVxN3F0Y096c0lHVXVnREFBQUFBQUFzeHFYVkEwYUhPSVFqMWYxR2g0QTFzVmVkWFAzMzZxTEJXZGdnQ24wQUFBQUFBSURGZUhiMXp0RWhEdWxCMVlXalE4Q2F1S2o2NCtxN3E3ZVBqY0ttVU9nREFBQUFBQUFzeHFtakE4ekJ2MVdQSHgwQzFzeXJtMWJyUDJsMEVOYWZRaDhBQUFBQUFHRCtQbEE5WlhTSU9UbGxkQUJZUXgrdGZyTDYzYWJqTitCQUZQb0FBQUFBQUFEemQzcWJjNDcyaTZvM2pnNEJhK292cWx0WDU0ME93bnBTNkFNQUFBQUFBTXpYa2VxMDBTSG16Q3A5T0xnblZqZXRQanc0QjJ0SW9ROEFBQUFBQURCZkw2amVPanJFbkQwNEs0emhNRjVXZlc5MTV1Z2dySmVUUmdjQUFBQUFBSWI1MWRFQkFEYlVxYU1ETE1CSHFrZFZkeG1jQTliWm02b2ZiRHJHNGdzR1oyRk5LUFFCQUFBQVlIdmRhM1FBZ0EzMDRlb0pvME1zeUNrcDlPR3czbHpkckhwaDlUbGpvN0FPYkxrUEFBQUFBQUF3UHcrdUxoZ2RZa0grc2ZxbjBTRmdBN3l1K3FIcTQ2T0RzUG9VK2dBQUFBQUFBUE56MnVnQUMzYks2QUN3SWY2cHVuMTE2ZUFjckRpRlBnQUFBQUFBd0h5OHVIcjk2QkFMOXJDc0tvWjVlV3IxbjBlSFlMVXA5QUVBQUFBQTRLcWRWcjE3ZEFqV3lxbWpBeXpCT1UybFBqQWZmOTUwVkFkY0pZVStBQUFBQUFCOHN2ZFVQMUw5WXB0N0ZqcnpkM2IxbU5FaGxzUzIrekJmZDYvZVBEb0VxMG1oRHdBQUFBQUFsenU5K3NicVdZTnpzSDRlV3AwM09zU1NuRkc5ZkhRSTJDRG5WbmVvTGhvZGhOV2owQWNBQUFBQWdIcHZkY3ZxcmswcnJXRlcyN0RkL2hWWnBRL3o5YXJxRDBlSFlQVW85QUVBQUFBQTJIWVByVzVZUFgxMEVOYldLNXBXclcrVFIxY2ZHUjBDTnN5ZlZhOGVIWUxWb3RBSEFBQUFBR0JidmIvNmllcU8xVWZIUm1ITmJkdnEvSnFPRi9pNzBTRmd3MXhhM2IwNk1qb0lxME9oRHdBQUFBREFObnBrMDZyOEo0OE93dG83cCtuamFSdmRiM1FBMkVEL1dEMXdkQWhXaDBJZkFBQUFBSUJ0OG0vVnJhdWZyYzRhbklYTjhJaW1VbjhidmJGNjRlZ1FzSUgrYzNYMjZCQ3NCb1UrQUFBQUFBRGI0akZOcS9JZlB6b0lHK1grb3dNTWRzcm9BTENCUGxUZGMzUUlWb05DSHdBQUFBQ0FUZmVoNmpaSEh4OGFuSVhOY2tiMXF0RWhCbnRDMDg0WHdIemRNNnYwU2FFUEFBQUFBTUJtZTN6VHF2ekhqQTdDUnRyMjFmbFZGK2E4YjFpRWoyYVZQdFZKb3dNQUFBQUFBTUFDbkZYOVd2WHcwVUhZV09kVkR4c2RZa1hjdi9xOWFtZDBFQmJ1eUJ6ZjU4THFncU9QVDFRZnZNTGpYNnUzSG4yOG9lMWRxWDdQNm5lcmF3M093VUFLZlFBQUFBQUFOczJUcS85VXZYOTBFRGJhbzl2ZWt2SEsvclY2VnZVam80T3dObmFxenpqNnVNeVhIK081UjZvM1Y2K3NYbG85cytsamJodDh0SHBrZGJmQk9SaklsdnNBQUFBQUFHeUtqMVozcm40aVpUNkxaN3Y5VDNiSzZBQnNySjNxNjZ1ZnErNVR2YjE2WS9YbjFUY1B6TFVzL201dE9ZVStBQUFBQUFDYjRPblZEYXNIanc3Q1ZuaDkwMHBoTHZmVTZqMmpRN0ExdnI3Nm5lcU1vNDlmcWE0NU5OSGl2TEo2OWVnUWpLUFFCd0FBQUFCZ25aMWQvWHgxeStxOWc3T3dQVTRkSFdBRlhWS2ROam9FVyttYm0xYnV2NnY2bytveng4WlppTk5IQjJBY2hUNEFBQUFBQU92cTJkVTNWZzhjSFlTdGNrSDFrTkVoVnRScFRjVStqUEE1MVI5WGI2bCt1YnI2MERUejlZVHF5T2dRaktIUUJ3QUFBQUJnM1h5OCtrL1Z6YlBGTjh2MytPckRvME9zcURPcnA0d093ZGI3dk9xKzFjdXJyeHVjWlY3ZTA3VDFQbHRJb1E4QUFBQUF3RHA1WHZWTjFmMUhCMkZyK2RnN3ZsTkdCNENqdnIxNlRYV1h3VG5tNVhHakF6Q0dRaDhBQUFBQWdIVndibldQNm9lcWR3N093dlo2Uy9XaTBTRlczTE9ydDQ4T0FVZGRxM3BROVo5SEI1bURaNHdPd0JnS2ZRQUFBQUFBVnQyTG1sYmwzeWRuQ0RQV2Fma1lQSkVqMmNXQTFmT24xUitQRG5GSS8xS2ROVG9FeTZmUUJ3QUFBQUJnVlgyaStvM3FKdFcvRHM0Q0YxVi9OenJFbW5oZ2RlSG9FSEFsZjFUZFpuU0lRemhTdldSMENKWlBvUThBQUFBQXdDcDZjZlV0MWQ5a1JUU3I0VW5WQjBhSFdCTWZ6SG5mcktZSFZ0Y2ZIZUlRL241MEFKWlBvUThBQUFBQXdDbzVyL3J0NmdlcXR3N09BbGQwNnVnQWErYVUwUUhnS2x5N3V2Zm9FSWZ3ajZNRHNId0tmUUFBQUFBQVZzWExxbSt0L3JLNmRHd1UrQ1R2cUo0N09zU2ErZnZxRGFORHdGVzRTZlV6bzBNYzBPdEdCMkQ1RlBvQUFBQUFBSXgyZnZWNzFmZFZieDZjQmE3S0EzS1R5VUZZcGMrcStvUFJBUTdvck9yOW8wT3dYQXA5QUFBQUFBQkdla1gxYmRXZnBUQmxOVjFTUFdoMGlEWDE0S1pqTkdEVmZIUFRUV1RyNlBXakE3QmNDbjBBQUFBQUFFYTRzUHI5Nm51eUxUZXI3V25WbWFOREhNTjFSZ2M0Z1k5V2p4d2RBbzdoRjBjSE9DQno1cFpSNkFNQUFBQUFzR3g3MWNuVm56U3Rmb1pWZHVyb0FNZndqZFU5Um9mWUI5dnVzNnArcE5vWkhlSUFWdlVHSXhaRW9ROEFBQUFBd0xKY1ZQMVI5ZDNWdnd6T0F2dHhadldNMFNHTzRVN1YzVWFIMklkWFZLOFpIUUt1d3VkVjN6STZ4QUc4ZjNRQWx1dWswUUdBcmZLNU83dDdIeG9kWWhzZE9ldmtQNmoreCtnY0FHeVZ6NjNNKzJPWTl3R0FWWFZHZGVlalA4SzZlR0NydVl2RTFhbzdWRi9VZEE3NGk4ZkdPYUZUcXZ1TkRnRlg0VWJWUDQwT01hUDNqUTdBY2xtaER3QUFBQURBSWwzY2RNUGhkNlRNWjcxY1dqMWdkSWhqdUZsVG1WL3JzVXIvNGRYSFI0ZUFxL0Qxb3dNY2dCWDZXMGFoRHdBQUFBREFvcnkyK3E3cUQ1dTIyNGQxOHV6cW5hTkRITU9kcnZEZnQ2bXVPeXJJUHAxVFBYUjBDTGdLNjFqb2YzUjBBSlpMb1E4QUFBQUF3THhkVXYxcDllM1Zxd2RuZ1lNNmRYU0FZN2hPZGFzci9QKzFtMHI5VlhmSzZBQndGYjVpZElBRE9IOTBBSlpMb1E4QUFBQUF3RHk5dnZvUDFYK3RMaHljQlE3cUE5VlRSb2M0aHArdXJuV2xuMXVIYmZmL3VYclo2QkJ3SmRjWkhlQUFGUHBiUnFFUEFBQUFBTUE4WEZMOWVmVnQxU3NIWjRIRE9yM1ZQU2JpVGxmeGM5OVRYWC9aUVE3QUtuMVdqVUtmbGFmUUJ3QUFBQURnc041VWZWLzEvNnN1R0p3RkR1dElkZHJvRU1md3BkV05qL0ZyZDExaWpvTjZkUFdSMFNIZ0NxNDVPc0FCMlAxbXl5ajBBUUFBQUFBNHFFdXJ2NnErdFhyNTJDZ3dOeStvM2pvNnhESDhYTFZ6akYrN1UzWFNFck1jeFBsTnV4L0Fxamh2ZElBRCtMVFJBVmd1aFQ0QUFBQUFBQWZ4MXVyN3EvOG4yLyt5V1U0ZEhlQTRybXE3L2N0OGZuWExaUVU1aFB1TkRnQlhjTTdvQUFld2pyc0tjQWdLZlFBQUFBQUFabkdrdWxmMUxkVkxCbWVCZWZ0dzlZVFJJWTdoTzZwdk9NRno3cmFNSUlmMHBxWmRFR0FWckdPaGY0M1JBVmd1aFQ0QUFBQUFBUHYxOXVvbTFhOVhueGljQlJiaHdkVUZvME1jdy9GVzUxL21GdFVYTERySUhKd3lPZ0FjOWU3UkFRNUFvYjlsRlBvQUFBQUFBSnpJa2VxKzFUZFhMeHFjQlJicHRORUJqdUhUcXR2dDQza250Yi9pZjdRblZQODJPZ1JVYng0ZDRBRCszZWdBTEpkQ0h3QUFBQUNBNDNsbmRiUHE3dFc1ZzdQQUlyMjRldjNvRU1kd2krcHo5dm5jZGRoMi82THFBYU5EUVBXVzBRRU9ZQjEyNFdDT0ZQb0FBQUFBckp2M1ZEdGI5SGplZlA3WTJLZTdObjdNViszeEZkWHpEL0ZuQ3V2aTFORUJqbU9XVmZkZlgzM3Zvb0xNMGFuVnBhTkRzUFZlTmpyQUFTajB0NHhDSHdBQUFBQlcyejFIQjlneTl4Z2RBQmppN09veG8wTWN3Mjcxb3pPK1poMVc2ZjlyOWF6UklkaHFINjllTVRyRUFYemg2QUFzbDBJZkFBQUFBRmJiMDFyUDdXRFgxYmRYM3prNkJMQjBENjNPR3gzaUdHNWJmZnFNcjdsTmRaMEZaSm0zVTBZSFlLdTlvTHA0ZElnRCtLTFJBVmd1aFQ0QUFBQUFyTFlqMWQrTURyRmw3ajQ2QUxCMHE3emQvaDBQOEpyck5KWDZxKzVwVFVmcHdBaW5qdzV3UU44d09nRExwZEFIQUFBQWdOWDNvT3FqbzBOc2tkdFduejA2QkxBMHI2ak9HQjNpR0w2MitnOEhmTzA2Ykx0L1NhdDlNd1diNjczVlUwYUhPS0Fiamc3QWNwMDBPZ0FBQUFBQWNFTG5WcWRWdnpNNnlKYTRSbE1SOXVkTHZ1NTlxdHN2K1pycjZ2YlYwMGVIWUdPc2NxRjhrTlg1bC9uZXBwVzhiNXhUbGtVNXJmcHY2YXhZcm51Mm50dnRYeTliN204ZG54d0JBQUFBWUQzY3EvcXQ2dXFqZzJ5Slg2NytiM1hwRXEvNTVPcFhsbmk5ZGZZYktmU1pqM09xUjQ0T2NRdzdIYTdRcjdwcjlYdHp5TEpJbDYyVXZ0WG9JR3lOdDFaL1BUckVBZDFnZEFDV3o1YjdBQUFBQUxBZTNsVTlZWFNJTGZKVjFZOHMrWnJQcVQ2dzVHdXVxeC9LR2NMTXh5T2FTdjFWZEtQcUt3NzVIbmRxUFJaM25qSTZBRnZsTjZvTFI0YzRvTzhlSFlEbFUrZ0RBQUFBd1BxNDUrZ0FXK1llUzc3ZUphM3VTdUZWczFQOTZ1Z1FiSVQ3anc1d0hIZWF3M3Q4UVhXTE9ielBvajJuZXZ2b0VHeUYvOU42Ny9CeW85RUJXRDZGUGdBQUFBQ3NqNWRVcnh3ZFlvdjhTUFdWUzc3bXc1Wjh2WFYyNStvelI0ZGdyWjFSdldwMGlHTzRadlV6YzNxdnU4M3BmUmJwU0hXLzBTSFllTStxZm45MGlFUDZ2dEVCV0Q2RlBnQUFBQUNzbDNVOTgzVWRYYTNsbjJuL3l1cE5TNzdtdXJwTzYxRlVzcnBXZVhYK1R6Uy9HMVp1V1gzK25ONXJrUjdVK202RHp1cDdhdldUVGJ2aHJLdnJWNTh6T2dUTHA5QUhBQUFBZ1BYeTZPck0wU0cyeU4ycWF5ejVtbGJwNzkrdjV2dmNITXg1cmZiZnRYbHN0MytaaytiOGZvdnl3ZXB4bzBPd2tSNVUvVlIxL3VnZ2gvUWZSd2RnRFAvUUFRQUFBSUQxY2xGMW45RWh0c2huVjdkZDhqVWZ1dVRycmJPdlRzSEJ3VHk2T250MGlHUDQvT3FINS95ZTY3S2J4U21qQTdCUlB0bzBoOSt0NmQ5UDYrNm5SZ2RnRElVK0FBQUFBS3lmK3pXdExtVTU3cjdrNi8xcjlkSWxYM09kL2Zyb0FLeWxWZDV1Ly9iVjFlZjhudDlRZmMrYzMzTVIvcjU2dytnUXJMMUxtMWJsMzdEcDVwMU44QVhWZnhnZGdqRVUrZ0FBQUFDd2ZqNmNWZHpMOUozVnlVdStwdkhkdng5cUtpdVg0ZE9xNjFhZlczMXA5YlhWTjFYZlVYM1drakp3ZUs5dnRXK2FXZFQyK0ZicHMra3VyWjVRL2Z1bWovZjNqbzB6VnorWlhuZHJuVFE2QUFBQUFBQndJUGVzZm5GMGlDMXlqNVpiaGoycSt1dW1BcG5qMjZsK3Z6cTF1c1krSHAreHorZGQxZU5ZWmNwNTFaZk0vWGZHb3B3Nk9zQnhmRlAxclF0Njc5dFd2MUdkdTZEM241Y0hWLys3dXVib0lLeU5qelRkQ1BmWDFkc0daMW1VTzQ4T3dEZ0tmUUFBQUFCWVQ2K3ZudE8wT3BuRnUxMzFPOVZaUzdyZVdkVXpxaDlmMHZYVzNjOGRmWXp5aUpiM3NjSGhYRkE5WkhTSTQxalU2dnlxNjFTM2FkcUtmSlY5dEhwa2RkZkJPVmh0SDYyZTFmVDU5eG5WaFVQVExOWTNWOTg5T2dUajJKb0JBQUFBQU5iWFg0ME9zRVd1Mlh6THBhczNyZmkrYnJWYmZWNzF4ZFZYVkY5VFhiLzZ4emxlajhXNjkrZ0E3TnZqbTQ0dFdVVlhyKzZ3NEd2WWRwOTE5WUhxYWRVZk5wMGwvemxOTjlzOXFjMHU4NnQrZVhRQXhySkNId0FBQUFEVzF6T3JON2E4ODhPMzNmK3YrdDZtYmZBdmU1eDBqUDgrMGEreE9WNWV2WHAwQ1BidC9xTURITWZOcWk5YzhEVytyL3E2NnMwTHZzNWh2YUo2VGROWjZHeXVDNi93K0VUMW9TczgzdFcwZmY3YnF6ZFVadzdLT05wMUdyc0REU3RBb1E4QUFBQUE2K3RJOVRmVmZVWUgyUktmVjkxcWRBaFd6dCtPRHNDK3ZhVjYwZWdReDdISTdmYXY2RzdWZjE3U3RRN2psT3ArbzBQd0tYWkdCOWd5OTJqYXpZY3Rac3Q5QUFBQUFGaHZEMjA2UnhaWXZuK3JIak02QlB0Mld0T05VS3ZvdXRWUEx1bGFkMjQ5Rm53K3ZQcjQ2QkF3MExXcjN4a2RndkhXNFJNMkFBQUFBS3lhcTFlZmNZWEhOWTd4MzhmN3RmMCs3MFMvWnZ0MkdPZTBOdi9zNWsxeFVmVjNvME1jeDA5WDExclN0YjZnK3BIcXFVdTYza0dkMDNUVDJxK01EZ0tEM0tQNm5ORWhHRStoRHdBQUFNQzZ1SHFMS2NRUFVyajd2aHB3U2RPVzRLeUhKMVVmR0IzaU9PNjQ1T3Y5Zkt0ZjZOZjBkMHloenpiNmQ5WHZqZzdCYXZDRkJ3QUFBQURyNElIVlhVZUhBTGlDSjFmdkhoMkNmVHQxZElEaitMTHF4a3UrNW85V245OXEzK1JROWMvVnk2ci9NRG9JTE5uL205WDVISFcxMFFFQUFBQUFZQjk4SHd0WU5mY2VIWUI5ZTBmMTNORWhqdVBucXAwbFgvT2tscjhyd0VIZGQzUUFXTEp2YnRwdUh5cGZDQUVBQUFBQXdLemVXRDF2ZEFqMjdRSFZwYU5ESE1lZEJsMzNib091TzZ2SFZHZU5EZ0ZMOUxkTlIwMUJwZEFIQUFBQUFJQlpXWjIvUGk2cEhqUTZ4SEY4Wi9YMWc2NTkvZXE3QjExN0Z1ZFhwNDhPQVV0eWorcEdvME93V2hUNkFBQUFBQUN3ZitkVUR4NGRnbjE3V25YbTZCREhNV3AxL21WK2Z2RDE5K3Yrb3dQQUVseS8rdlBSSVZnOUNuMEFBQUFBQU5pL2gxUWZHeDJDZlR0MWRJRGorTFRxZG9NejNMYTY5dUFNKy9HbTZ2bWpROEFDZlhyMXNPcWFvNE93ZWhUNkFBQUFBQUN3ZjdiYlh4OW5WczhZSGVJNGJsbDk5dUFNMTYxK2VuQ0cvVHBsZEFCWW9EK3IvdjNvRUt3bWhUNEFBQUFBQU96UEM2dlhqUTdCdmoyd3VtUjBpT01ZdmQzK1pkWmwyLzBuVmg4WUhRSVc0RzdWYjR3T3dlcFM2QU1BQUFBQXdQNVluYjgrTHEwZU1EckVjZXcycmRCZkJUZXF2blowaUgyNHFOVWVVemlJRzFYM0hSMkMxYWJRQndBQUFBQ0FFM3R2MHdwaDFzT3pxM2VPRG5FY3QyMDZNM3RWM0cxMGdIMDZ0ZWxtRGRnRVgxMDlydFg2WE1BS1V1Z0RBQUFBQU1DSjNhKzZlSFFJOXUzVTBRRk9ZRlcyMjcvTW5hdXJqdzZ4RCsrb25qazZCTXpCbDFYUHJ6NTNkQkJXbjBJZkFBQUFBQUNPNzZMcS9xTkRzRzhmcUo0eU9zUnhmRjMxM2FORFhNa1hWajh5T3NRK25USTZBQnpTRnpXVitWODJPZ2pyUWFFUEFBQUFBQURIOTdqcS9hTkRzRytuTjkyRXNhcnVPRHJBTWZ6ODZBRDc5UFRxM2FORHdBRjljZlc4cHUzMllWOFUrZ0FBQUFBQWNIejNIaDJBZlR0U25UWTZ4SEhzdExxRi9vOVduemM2eEQ1YzB1b2ZxUUJYNVFiVnk2cHZHQjJFOWFMUUJ3QUFBQUNBWXp1amV2SG9FT3piQzZxM2pnNXhITjlmZmZub0VNZndhZFhQalE2eFR3K29MaDRkQW1ad282YTU1RXRIQjJIOUtQUUJBQUFBQU9EWXJNNWZMNnUrY3Z0T293T2N3THBzdS8vZTZzbWpROEErM2JsNmR2VlpvNE93bmhUNkFBQUFBQUJ3MVQ1YVBXeDBDUGJ0dzlVVFJvYzRqbXRXUHowNnhBbmNvUHF1MFNIMjZaVFJBZUFFUHFPNlgzVjZkWTJ4VVZobkNuMEFBQUFBQUxocXAxZWZHQjJDZlh0d2RjSG9FTWZ4azlWbmpnNnhEK3V5U3YrNTFkdEdoNEJqK0tycXBkVXZqUTdDK2xQb0F3QUFBQURBcHpwUzNXZDBDR1p5MnVnQUovQ0lhbWNOSHV0U1FCNXBXdjBNcTJTbitwWHFqT3JiQm1kaFF5ajBBUUFBQUFEZ1V6Mjdlc3ZvRU96Ymk2dlhqdzdCMGoyb3VuQjBDRGpxcTZybk45ME1kcDNCV2RnZ0NuMEFBQUFBQVBoVTl4NGRnSm1jT2pvQVEzeW9ldXpvRUd5OWExVC9wWHB0ZGVPeFVkaEVDbjBBQUFBQUFQaGs3NmllTmpvRSszWjI5WmpSSVJqbWxORUIyR3EzcWQ1US9VbDFyY0ZaMkZBS2ZRQUFBQUFBK0dUM3JTNGRIWUo5ZTJoMTN1Z1FEUE1QT1c2QjVidHg5WkxxVWRWWERFM0N4bFBvQXdBQUFBREE1YzZ2SGpBNkJET3gzVDVXNmJNc042OWVYTDJnK3A3QldkZ1NDbjBBQUFBQUFMamNvNm9Qanc3QnZyMmlPbU4wQ0laN1NQV0owU0hZV0o5ZTNhNTZaZlhNNm52SHhtSGJLUFFCQUFBQUFPQnk5eDRkZ0psWW5VL1ZSNnRIamc3Qnh2bUs2aytxZDFlUHFMNTlhQnEyMWttakF3QUFBQUFBd0lwNFJkTUtUTmJET1NseHVkd3AxZDFHaDJEdC9idnFKNnVmclg0b2k2TlpBUXA5QUFBQUFBQ1lXSjIvWGg3UlZPcERUVGZqdkxyNnR0RkJXRHVmVmYzSDZqWkhmL3owc1hIZ2t5bjBBUUFBQUFDZ1BsUTlhblFJWm5MLzBRRllPYWZrNDRJVHUzcjFIZFhOano2KzgralB3VXBTNkFNQUFBQUFRSjFXWFRBNkJQdDJSdldxMFNGWU9RK3YvcUw2ek5GQldDbWYzVlRhZi9mUngzYzFiYTBQYTBHaER3QUFBQURBdHJ1MGFXVXY2OE1xYks3S3VkVkRxN3VQRHNJUTE2Mit2cnJCRlI0M3JMNXFaQ2c0TElVK0FBQUFBQURiN3FuVk8wZUhZTi9PcXg0Mk9nUXI2NVFVK3V0cXA2bTcvTFNtYyt3disvSGFUZWZjWC9hNFh2VTUxWmNjZlh6cDBjZjFsaDBZbGtHaER3QUFBQURBdHJ2MzZBRE01TkhWMmFORHNMSmVXNzIwK3A3UlFUYlVrZEVCWU50Y2JYUUFBQUFBQUFBWTZNM1ZjMGFIWUNhMjIrZEVIS0VCYkF5RlBnQUFBQUFBMit3K1dYRzZUbDdmdFBvYWp1Y3gxVm1qUXdETWcwSWZBQUFBQUlCdGRXNTErdWdRek9UVTBRRllDK2ZuN3phd0lSVDZBQUFBQUFCc3E0ZmxMUFoxY2tIMWtORWhXQnYzR3gwQVlCNFUrZ0FBQUFBQWJLdDdqdzdBVEI1ZmZYaDBDTmJHbTZ2bmp3NEJjRmdLZlFBQUFBQUF0dEUvVlA4OE9nUXp1Zi9vQUt5ZFUwWUhBRGdzaFQ0QUFBQUFBTnZJNnZ6MThwYnFSYU5Ec0hhZVdIMWdkQWlBdzFEb0F3QUFBQUN3YmQ3WHRIMDc2K08wNnNqb0VLeWRpNm9IakE0QmNCZ0tmUUFBQUFBQXRzMzltNG8rMXNORjFkK05Ec0hhT3JXNmRIUUlnSU5TNkFNQUFBQUFzRTB1emxuczYrYkoyVGFkZzN0SDljelJJUUFPU3FFUEFBQUFBTUEyZVVMMTN0RWhtSWtiTURpc1UwWUhBRGdvaFQ0QUFBQUFBTnZrYjBjSFlDYnZxSjQ3T2dScjcrblZ1MGVIQURnSWhUNEFBQUFBQU52aVg2cS9IeDJDbVR3ZzU1OXplSmRVcDQ0T0FYQVFDbjBBQUFBQUFMYkZ2VWNIWUNhWFZBOGFIWUtOY1ZwMThlZ1FBTE5TNkFNQUFBQUFzQTArVmoxMGRBaG04clRxek5FaDJCanZxNTQwT2dUQXJCVDZBQUFBQUFCc2d3ZFc1NHdPd1V4c2tjNjhuVEk2QU1Dc1Rob2RBQUFBQUFBQXJ1Q2lwdUw5bk9yY0svejNzWDd1UlA5LzJjOWRzc3pmQklkMlp2V00wU0hZT00rcjNscDl6ZWdnQVB1bDBBY0FBQUFBNENBdTZmTHlmRjdGK3psTmhmNnEyYW0rdkxwaDArLzdtV1BqYklVSDVpWU01dTlJZGIvcXowY0hBZGd2aFQ0QUFBQUF3R1k3VW4yaWd4ZnZ4M3JPZWN2OFRTekoxYXF2cUc3UVZONWY5dU0zVk5jKytwemZTcUcvYUpkV0R4Z2RnbzExZXZVL3E4OFluQU5nWHhUNkFBQUFBQUNyNC96bVg3eWYyMVRxYzdtclZWL1pKNWYyTjZpdVgxM3pCSzk5Mm1LalVUMjdldWZvRUd5c0QxV1ByZTR3T2dqQWZpajBBUUFBQUFER2UwZjF0ZFhGZzNOc21xdFhYOVducnJqLytrNWMzRitWdHh4OXNGaW5qZzdBeGpzbGhUNndKaFQ2QUFBQUFBRGpmVVYxbytvRmczT3NxNnRYWDkybnJyai8rdW9hYzd5TzFmbUw5NEhxS2FORG5NRFZxL2RVWHpBNnlJcjV6ZXF2UjRmWXB4ZFhyMnY2WEFHdzBoVDZBQUFBQUFDcjRSZFQ2Si9JU2RYWDlNbWwvV1hGL1RMT3cxYm9MOTdwMVVXalE1ekF6VkxtWDVXN3RqNkZmazJyOU84MU9nVEFpU2owQVFBQUFBQld3MDlWdTlWWm80T3NnSk9hamlDNDhvcjdyNnMrZlZDbWM2cS9IM1R0YlhHa09tMTBpSDI0NCtnQUsrcGJxbSt0L21sc2pIMTdTUFYvcW11TkRnSndQQXA5QUFBQUFOaDhGemFWa1lkOS9HSDEwMHZPdmswK28vcTU2bTlHQjFtaVQyc3E2YSs4NHY3cmp2N2FLbmx1MDk4bEZ1Y0YxVnRIaHppQjYxUzNHaDFpaGQybGFldjlkWEIyOVlqcTUwY0hBVGdlaFQ0QUFBQUFySTRqMVNlYVQvbCs3dEVmUDE1ZFBLZDgvemVGL3FMOVlwdFo2SDk2VTBsL3hkTCtoazJyOE5mbCs5UzIyMSs4VTBjSDJJZWZ5b3J1NDdsRDlidXQvckVKbHprbGhUNnc0dGJsSDBvQUFBQUFzR291N3ZMU2ZGNlBjNXRLL1ZYMTh1cFYxYmVQRHJMQnZySDZydW9mUndjNW9NOW9Pcy8raXFYOURack92Vi8zNzBjL2ZYU0FEZmZoNmdtalEreUQ3ZmFQNzNPcUgyMDl4ckttT1cydk9ubDBFSUJqV2ZkL1FBRUFBQURBZnB6ZmJLdmE5L000ZjZtL2c5VnhyK3J2Um9mWWNML1E2aGY2MTJncTdxKzg0djZycTZzUHpMVW9yNm5lT3pyRWhudHdkY0hvRUNmd1JkVVBqZzZ4QnU3YStoVDZOYTNTWDRmZElZQXRwZEFIQUFBQVlCMzhVM1h0RHI3eS9aS2xKOTVjajZyK292cmMwVUUyMk8ycTMycjYyQjN0bXRVMzlLa3I3cis2dXRyQVhNdG11LzNGTzIxMGdIMjRROXYxY1g5US83SDYvT29EbzRQczB5T2FqcFQ1ek5GQkFLNktRaDhBQUFDQWRYRFBvdy9HdTZDNmYvWDdvNE5zc09zMGxmckxMRGl2MWVYRi9RMnY4T05YcHNBc2hmNml2Ymg2L2VnUSsyQzcvZjA1cWVubWg3OGNIV1NmenEwZVV0MWpkQkNBcTZMUUJ3QUFBQUJtZGQvcTkvTDl4VVg2eFJaVDZGK3J1bjZmWE5yZm9LbTQzMW5BOVRiQmg2cFhqQTZ4NGRaaHUvTnZxYjVwZElnMWN0ZldwOUN2dWw4S2ZXQkYrUWMzQUFBQUFEQ3JNNXZPUi82WjBVRTIySGMybFlldlBlRHJyOU5VM0Y5NXhmMlhwN2lmMVRPcVMwZUgyR0JuVjQ4WkhXSWZyTTZmelRkV0oxZDdvNFBzMDJ1cmwxVGZPem9Jd0pVcDlBRUFBQUNBZzdoWEN2MUYrNFhxTjA3d25PdDIxU3Z1dnl6Ri9iellibit4SGxxZE56ckVDVnk5dXYzb0VHdm9ycTFQb1Y5MVNncDlZQVVwOUFFQUFBQ0FnL2lINm95bWJhaFpqRHMySFcxd2Z2V1pUVVg5bFZmY2YrbXdkTnZoNHVwWm8wTnN1SFhZYnYrbTFSZU9EckdHZnJiNjdlcUMwVUgyNmJIVlBhdlBIcHdENEpNbzlBRUFBQUNBZy9yYjFxT01XMWVmVmIyNCt2enFTd1puMlZZdnF6NDZPc1FHZTBYVGpVR3J6bmI3QjdOYi9YanJjYVJDVFRkUG5kNTBFd0xBeXJqYTZBQUFBQUFBd05wNldIWFc2QkFiN3VTVStTUFpibit4MXVHR29HdFh0eG9kWW8zZFpYU0FHZDJ2T2pJNkJNQVZLZlFCQUFBQWdJTTZyM3JBNkJDd1FBcjl4VG1uZXVUb0VQdndVMDJsUGdkejg5YnJ1SUszVk04ZkhRTGdpaFQ2QUFBQUFNQmgzS2U2ZEhRSVdJQjNWZjh5T3NRR2UwUlRxYi9xYkxkL09GZHYvZjRNVHhrZEFPQ0tGUG9BQUFBQXdHRzhvM3JLNkJDd0FGYm5MOWI5UndmWWh5K3Fiam82eEFhNHkrZ0FNM3BTOWY3UklRQXVvOUFIQUFBQUFBN3JYcU1Ed0FJbzlCZm5qT3BWbzBQc3crM1RvOHpEOWF2dkdoMWlCaGZsT0JsZ2haaUlBQUFBQUlERGVsNzErdEVoWUk3T3p6bmFpN1FPcS9Oci9iYUtYMlYzR1IxZ1JxZm1PQmxnUlNqMEFRQUFBSUI1K052UkFXQ09ubCtkTnpyRWhqcXZldGpvRVB2d3pVY2Z6TWZ0cW11TURqR0RkMWJQR0IwQ29CVDZBQUFBQU1COFBMZzZlM1FJbUJQYjdTL09vMXVQenhWVzU4L1g5YXFmSEp4aFZxZU1EZ0JRQ24wQUFBQUFZRDdPclI0ME9nVE15ZE5IQjloZzY3RGQvdFdxMjQ4T3NZSHVNanJBako1ZXZXdDBDQUNGUGdBQUFBQXdML2V1am93T0FZZjB1dW9kbzBOc3FOZFhMeDBkWWg5dVduM1I2QkFiNkllcUx4a2RZZ2FYVnFlT0RnR2cwQWNBQUFBQTV1V3RPWE9ZOVdkMS91S3NTemxxdS8zRnVGcnI5MmY3Z09yaTBTR0E3YWJRQndBQUFBRG02VzlIQjRCRGV0cm9BQnZxZ3VvaG8wUHN3N1dyVzQwT3NjSHVNanJBak41WFBXbDBDR0M3S2ZRQkFBQUFnSGw2WnZXVzBTSGdnTTZ1WGpJNnhJWjZmUFhoMFNIMjRWYlZkVWFIMkdCZlYzM1A2QkF6T21WMEFHQzduVFE2QUFBQUFBQ3d0cTVXZldWMXc2T1BHeHo5OGN0R2hvSkRlRmEyMTE2VSs0OE9zRS9ydGlYOE9ycHI5ZExSSVdid3ZLWWpaYjVtZEJCZ095bjBBUUFBQUlBVHVWcjFWVjFlMkY5VzNuOURkYzJCdVdEZWJMZS9HRytwWGpRNnhENThZWFhUMFNHMndHMnEzNmcrTVRySVBoMnA3bGY5K2VnZ3dIWlM2QU1BQUFBQWw3bXN1TC9pYXZzYk5oWDMxeGlZQzViaDB1b1pvME5zcU5PYVN0RlZkL3ZxNnFORGJJSFBiRHJhNEdHamc4emc5T3AvVnA4eE9BZXdoUlQ2aDNQZEkyZWQvRG1qUXdBQVMzSGR5cndQQU52aFFUa3JsYzEzeGVMK2l1Vzk0cDV0OXNycWc2TkRiS0NMcXI4YkhXS2ZiTGUvUEhkdHZRcjlEMVdQcmU0d09naXdmUlQ2aC9QZzBRRUFnS1V4N3dQQTlyamU2QUF3UjFmdjJGdmxLKzdoazlsdWZ6R2VYSDFnZEloOStNYnFXMGFIMkNJL1dIMVo5YTdSUVdad1NncDlZQUNGUGdBQUFBQ3N2OHVLK3l1dXRsZmN3MndVK290eC85RUI5dWxPb3dOc21aM3F6dFgvR0Ixa0JpK3VYdGMweHdJc2pVSWZXS1lQSGpucjVORVpBSURsc0ZVcEFDekdGWXY3SzViM1g1L2lIZzdqZmRWclJvZllRTytvbmpzNnhENWNyYnI5NkJCYjZDNU41OUlmR1p4akZxZFU5eG9kQXRndUNuMEFBQUFBV0QxWHI3NjZxOTRxL3pNRzVvSk45ZlRXcTFSY0Z3K29MaDBkWWg5K3NQcmkwU0cyMEZkVk42citmblNRR1R5aytqL1Z0VVlIQWJhSFFoOEFBQUFBeHJtc3VMK3FyZklWOTdBOFR4OGRZQU5kVWoxb2RJaDl1dVBvQUZ2c0xxMVhvWDkyOVlqcTUwY0hBYmFIUWg4QUFBQUFGdStLeGYyVnQ4cFgzTU5ZRjFYUEdSMWlBejI5T25OMGlIMjRWdlZUbzBOc3NaK3BmcTA2ZDNTUUdaelMvQXY5UDVyeit3RWJSS0VQQUFBQUFQTno5ZXByK3VUVjlvcDdXRzEvWDMxOGRJZ045R001eG9BVHUwNTF6dWdRSytDUFJ3ZUFvM3plWGtFS2ZRQUFBQUNZM1dYRi9aVzN5bGZjdy9wNTJ1Z0FBQURIb3RBSEFBQUFnR083WW5GL3hmTCs2MUxjdzZaUTZBTUFLMHVoRHdBQUFNQ2l2V1IwZ0gwNHFXTnZsZi9wQTNNQmkvWFc2czJqUXdBQUhJdENId0FBQUlCRmVsSDFtNk5EWE1GbHhmMVZiWld2dUlmdGNtNzE0TkVoQUFDT1I2SFBwcnBrZEFCZ0svaGNBNnZCMzBWZ0dYeXVnWU41YS9WVDFVVURybjFWeGYxbFcrVXI3bUg3dkxNNm8vcm5veitlMGZRNTZzaklVQUFBSjZMUVp4TTlxSHJlNkJEQXhudEg5VjlHaHdETSs4QlN2Q1B6UGh6RVI2c2ZyYzVhOEhWT3FyNjJUOTBxWDNFUDIrbTg2bC82NU9MK2pPcnNrYUVBQUE1S29jK21PYTM2cFozZFBYZldBb3YwbHVxbU83dDc3eDRkQkxiY2FkVXZaVVVOc0ZodnFXNWFtZmRoTmhkWFAxTzlhWTd2ZWVYaS9yTHlYbkVQMitzOWZlcXEremRYbDQ0TUJRQXdUd3A5TnNuOXFsOVI1Z01MOXZxbU12LzlvNFBBbHJ0ZjlTc3A4NEhGZW4xVG1XL2VoOW45V3ZYY1E3eit5NnZ2NkZPM3l2KzB3MGNEMXRBRjFldjYxRlgzaTk0QmhOWHl1dW8xVFI4SHIyMjZvZU5qVGJzdm5OTjBjOWUxcXM5dW1rZStxdnIyNnJ1YjVwR2RPZWY1NHhtZi96dlZkZWFjWVpWeVhKbnhXdTBjVjJYVnh1eWd6cSsrcVBySVBwLy94T29uRnBabS9qWmxuR3J6eDJwdWRvNmNkZkoxcW8rUERnS0hkTy9xMStaZDVoODU2MlFsQVhCRi8xVDkwTTd1M29kR0J6a0U4ejZiNE41TkpjRzg1Mm56UG5CRi8xVDlVTFhPOC82SlhLLzlmK01FWnZIWDFXOGU4ajBlV3QzaDhGR0FOZlMrUG5YVi9adWFkdjVndTc1dU9WTDlRL1dFcGhMbkhZZDRyeStwYmxYZHFhblltb2RaUzdIM1ZWOHdwMnV2WWc3anRWNDVhdlhIN0tBZVd0MXhodWZmdkhybWdyTE13NmFPVTIzZVdDMk1RcDlOOE5jN3UzdS91WWczVnVnRFYvQ0s2a2QyZHZmVy9admU1bjNXM1R3S2dtTXg3d09YZVVYMUkyMSsyWDI5TnYvM3lQSTlvL3F4NnBKRHZvOUNIemJmaGRVYit0UlY5eDhjR1dvTmJNUFhMUmRWajZqK3JHa2w2cng5VC9WZnFoODk1UHVzU2pFN09vZnhXcjhjNnpKbUIvWDlUUVg0ZnUxVWIyMWF5YjVLTm4yY2FuUEdhdUd1TmpvQUhOSmZMcXJNQjdpQ0YxYzMyNEF5SDliZFg3YTRNaC9nTWkrdWJwYWlHdzdpZGRYdE9ueVpEMnllZjZ1ZVUvM2ZwbFdCMzlKMHcvbTNIdjMvLzl0MFRJY3luMGRXWDEzZHVjVVVXRlV2YmJyNTdNWUx2TWEyTUY3clo5UEg3RTNOVmhEWGRLUFUvUmVRNVRBMmZaeHFjOFpxS1JUNnJMTS8yOW5kKyszUklZQ045N3pxNWp1N2UxYTF3MWgvVnBuM2dVVjdYdE1XZnVaOW1OMEhtMWIzZkd4MEVHQ29pNnQvcVI1ZS9WN1RqamRmV0gxKzljTk5aMEUvcEdsVi9rV0RNckthM2xYZHN2clo2dDFMdXVhTHFwT3JleTdwZXB2RWVLMmZiUm16ZzVhOUQyemFPV2EwYlJtbld2K3hXcXFUUmdlQUEvcVRuZDI5M3g4ZEF0aDRUNjl1dmJPN2QvN29JTERsL3FReTd3T0w5dlRxMXBWNUgyWjNRZE5abk84WW5BTllyZy8zcVdmZHY3N3Bjd0xNNHFsTjVkVTVBNjU5UWZWYjFXdXJVNnBQRzVCaDNSaXY5Yk10WTNaaDllQUR2dmFEMWVPYS9weEcyWlp4cXZVZnE2VlQ2TE9PL3NmTzd0NGZqZzRCYkx6SFZ6KzdzN3UzZFhmN3dZcjVINVY1SDFpMHh6ZDlNOEM4RHdmekM5VkxSb2NBRnVhUzZzMTk2bG4zWjQ0TXhjYjRtNllTNmRMQk9SN1l0TXZNbzdLejhmRVlyL1d6VFdQMmhPcERoM2o5S1kwcmliZHBuR3E5eDJvSW4raFlOMytrekFlVzRPSFZiWlg1TU53ZnBjd0hGdS9oMVcxVDVzTkIvYS9xb2FOREFIUHprYWF0ZCsvVmRMUE9kelNkZFgrRDZuYlZuemJ0YXFQTVp4NytvUHFOeGhkWWwzbHM5ZXVqUTZ3dzQ3Vit0bTNNRG51Mit0ODM3VFN6Yk5zMlRyVytZeldNUXA5MTh2czd1M3YvNytnUXdNWjdZSFhIbmQyOWkwY0hnUzMzKzVWNUgxaTBCMVozYkRydkY1amRZNnYvTmpvRWNDQ1hOcTI2dit6djhZOVhYMTd0VmpkdStrYitBNnBYNVRnYUZ1TytUVGVGclpwN1Y0OGVIV0lGR2EvMXMyMWo5cmJxQlhONG4xUG04QjZ6MkxaeHF2VWRxNkVVK3F5TDM5dlozZnVUMFNHQWpYZWY2aGQyZHZkVzVXNUkyRmEvVjVuM2dVVzdUOVBLUS9NK0hNeGVkZWZxeU9nZ3dJRmNyZnE2NnFlYmpybDZjdlhPcHIvVEhnZC9QSHlXUWRoaVQ2MStiWFNJNC9qVjZ1elJJVmFJOFZvLzJ6aG1wemFmZjVjK3VQckVITjVuUDdaeG5Hbzl4Mm80aFQ3cjRMZDNkdmYrYkhRSVlPUDl4Yzd1M2oxMmR2ZDhReExHK3UzS3ZBOHMybDlVOTBnUkNRZDFadE5xM3EzNUJockFQdDFuZElBMThQN3FUdFVsbzRNY3h3ZXIvek02eElvd1h1dG5HOGZzNHVyME9iM1gyZFVqNXZSZXg3T040MVRyT1ZZclFhSFBxdnZObmQyOXZ4d2RBdGg0LzNObmQrOTNSNGNBK3MzS3ZBOHMyditzelB0d2NKK29mcXg2NytnZ0FDdm10ZFdMUjRkWUEzZXZQbkxJOTlpdC9sUDF5S2FqSXo1YVhWUjl1RHFqT3EzNjBlcWtRMXpqL2psdW9velhPdHJHTVh0eTlZRTV2VmN0Wnl2M2JSeW5Xcyt4V2dtSEdVUllwQ1BWciszczd0MTdkQkJnNC8zWG5kMjlQeDBkQXJiY2thWXR4c3o3d0tMOTE4cThEd2QzcFBxNTZqV2pnd0NzSUt2elQrelIxUk1POGZyUHJmNmcrdVhxMDYvaTEzZVBQcjY1K3ZucVg1dHU1SHpjak5mNXRPcG5tMWFTYmpQanRYNjJkY3p1UDZmM3VjeXJtbzZYT25uTzczdVpiUjJuV3IreFdobFc2TE9LamxTL29zd0hsdUMzbFBrdzNKSHFWMUxtQTR2M1d5bno0YkQrYTRmNzVpUEFwdnBZOWREUklWYmNKVTBGMUVIOXgrcDExYTkzMVFYV1Zmbks2ckhWL2RyLzRzYWZybDVmM2F1Nnpvd1pONG54V2ovYk9tYnZySjR6aC9lNXNrV3QvTjdXY2FyMUc2dVZvdEJuMVJ5cGZtbG5kKzkrbzRNQUcrMUk5Y3M3dTN2M0hCMEV0dHlSNnBlYXZxQUFXSlFqVFNzWDdqazRCNnk3djZ2KzkrZ1FBQ3ZxSWRVNW8wT3N1RWRYYnpuZ2EzKytlbHJUcXRTRCtLV21HeTZPMTRmY3FIcDU5WmpxYXc1NG5VMWl2TmJQdG83WmFkV2xjM3kveXp5aTZZejJlZHZXY2FyMUc2dVZvdEJubFZ4YS9mek83dDVwbzRNQUcrMlM2aTV1SElMaExtMzZRc1M4RHl6U0pkVmRjdU1RSE5ZL05IMERFSUNyWnJ2OTR6dlN3VzhLdTNWMWFyVnp5QXkzclg3L0tuNysrdFVUcTcrdnZ1dVExOWdVeG12OWJPdVlYVkk5YUlibmYrRU16ejIzNldhdGVkcldjYXIxRzZ1Vm85Qm5WVnphVkxETjhoY2FZRllYVjdmZjJkMTc4T2dnc09VdWJTcll6UHZBSWwxYzNiNHk3OFBodkwzNnFlckMwVUVBVnRRTG03WWw1dGhlVWYzekFWNzMxZFVETzN5QmRaay9iRHBUdXVvTG1yWnBmbTMxRTNONi8wMWh2TmJQdG83WjA2c3o5L25jNnpUN2pkN3ozc3A5VzhlcDFtK3NWczUrejBxQVJicWt1dFBPN3Q3RFJ3Y0JOdHFGMVcxMmR2ZWVORG9JYkxsTHFqdFY1bjFna1M2c2JsT1o5K0Z3enE1K3RQclE2Q0FBSzh6cS9CTjd3Z0ZmZDgvcU0rZVk0NlRxTDZxWFZyOVRYWHVPNzcxSmpOZjYyZFl4dS84TXovMnBwbi9YZmtYMWpuMis1blZOTzFYZGFLWlV4N2F0NDFUck4xWXJ4d3A5UnJ0c3RheHY2Z09MZEY3MTQ4cDhHTzZ5MWJMbWZXQ1J6cXQrUEdVK0hOWWxUVnR5dm1GMEVJQVY5cjZtTFlvNXZvT1VXTi9mVk9qTTJ3OVZmNVJ5K0hpTTEvclp4akU3czNyR0RNKy9ZOU1LOXp2TmVKMTVydnpleG5HcTlSeXJsYVBRWjZTTHF0dnQ3TzQ5ZW5RUVlLT2RVOTFpWjNmdldhT0R3SmE3cUxwZFpkNEhGdW1jNmhhVmVSOE83emZ5ZHduZ1JFNXQrbHFIWTN0YjllWUR2TzdYNXgyRWZURmU2MmRieCt3QlRUZWc3c2NYVlQ5NDlML3YwbXhiMXordStleFd0YTNqVk9zM1ZpdEpvYzhvRnpWdGZmMjQwVUdBalhaMmRmT2QzYjBYamc0Q1crNmlwcTJ2emZ2QUlwMWQzYnpwSEZ2Z2NPNTk5QUhBc1YzY2JGc0liNnZYSE9BMW41Vnowa2N4WHV0bkc4ZnMwcVl6NWZmcjlsM2VoMzVsMDZyMy9icGd4bXNkeXphT1U2M25XSzBraFQ0alhGamRlbWQzNzRtamd3QWI3YXpxcGp1N2V5OGRIUVMyM0lYVnJiTU5KYkJZWjFVM2JUb0RFRGljWnpldHpnZmcrSjdjdEkwd3gvZlBCM2pOVFp2T2VHYjVqTmY2MmNZeGUxYjF6aG1lLzNOWCt2Kzd6bmk5KzFkSFpuek5sVzNqT05WNmp0VktVdWl6YkJkVXQ5clozWHZLNkNEQVJ2dTM2aVk3dTN0N280UEFscnVndWxWbDNnY1c2ZCtxbTFUbWZUaThOelR0cXJQZkxURUJ0dGw5UmdkWUV3Y3BzV1paa2NsOEdhLzFzNDFqZHVvTXovMm02bHV1OUhNL1hWMW5odmQ0Vy9XY0daNS9WYlp4bkdvOXgyb2xLZlJacHZPcm45alozWHY2NkNEQVJudHY5UU03dTNzSCtVY1NNRC9uTjIwTFp0NEhGdW05MVE5MHNHK09BSi9zUTlXUE5oMWZBY0R4dmFsNjN1Z1FhMktXbFptWHVmNk16MzlWMHpuTDgzNjgvd0RaMTUzeFdqL2JObWJ2YjdhRkkxZGU4VjExN2VwblpyenVmV2Q4L3BWdDJ6alYrbzdWU2xMb3N5em5WVCsyczd2M3JORkJnSTMyenVyN2QzYjMzamc2Q0d5NTg2b2ZhOXBXQzJCUjN0bTBZc0c4RDRkM1lmVlQxZHRIQndGWUUxYm43OTlCYmhUN21ybW5ZTCtNMS9yWnRqRjdVSFh4UHA5N3RhWXoyYS9LckZ1NVA3WERIYk95YmVOVTZ6dFdLMG1oenpKOG9ycmx6dTdlYzBjSEFUYmFXNXZLL0xlTkRnSmI3aFBWTFN2elByQkliMjBxODgzN01CKy9WUDNENkJBQWErTGM2dTlHaDFnakh6dkFhNjQzN3hEc20vRmFQOXMwWmtlcUI4encvQnRYWDNLTVg3dFI5ZFV6dk5mRjFXa3pQUC9LdG1tY2FyM0hhaVVwOUZtMGM2dGI3T3p1dldCMEVHQ2p2YUdwekgvWDZDQ3c1YzZ0YmxHWjk0RkZla05UbVcvZWgvbjQzeW1tQUdieDhCeFBNb3VQSCtBMTE1NTdDdmJMZUsyZmJScXo1elhiVGQxM1BNR3YzMlhHNjU5V1hUTGpheTZ6VGVOVTZ6MVdLMG1oenlKOXZQcVJuZDI5RjQwT0FteTBNNm9mMk5uZGU5L29JTERsUGw3OVNHWGVCeGJwak9vSEt2TSt6TWNUcXY4Nk9nVEFtckhkL3VMdGQ0dG1Wb1B4V2ovck9tYW56dkRjYTFhM1BzRno3dHhzUGVsN211MU0rTU5hMTNHcTdSdXJoVlBvc3lnZnEyNitzN3YzNHRGQmdJMzJ5dW9tTzd0N0h4d2RCTGJjeDZxYlYrWjlZSkZlV2Qya011L0RmTHltYVNYTWtkRkJBTmJJeTZwL0doMWl6WHptQVY1ejF0eFRzRi9HYS8xc3k1aDlxSHJpRE0vL2llcTZKM2pPbDFZL09HT09VMlo4L21XMlpaeHEvY2RxSlNuMFdZU3pxeC9lMmQxNzJlZ2d3RVo3U1hXem5kMjlqNHdPQWx2dTdPcUhtNzZ4QmJBb0w2bHVWcG4zWVQ3ZVYvMVkwM0U1QU95ZjFmbXpPMGlKdGFuLzV2dkVBdDV6M25PNThicmNPb3hYYmMrWW5WNWRPTVB6ZjI2Zno3dnJqRG1lWGIxOXh0ZlU5b3hUcmY5WXJTU0ZQdlAya2FhQzdSOUhCd0UyMnZPYmRnSDUyT2dnc09VKzBsU3dtZmVCUlhwKzB5NGc1bjJZai9PcUg2L09IQjBFWU0xOHNIck02QkJyNk44ZDREWHZuM3VLMVhDUU03UlBaTjcvUmpaZWwxdUg4YXJ0R2JQVFpuanU1elo5RGJrZnQycTJQOE1qMWYxbWVQNWx0bVdjYXYzSGFpVXA5Sm1uczZxYjd1enV2V3AwRUdDalBhTzY1Yzd1bnRWRU1OWloxVTByOHo2d1NNK29icGxWeERBdlI1ck9uelIvQTh6dUFkVUZvME9zb2E4NndHdGVQdmNVcTJFUlplNUIzblBuT0w5bXZDNjNEdU5WMnpGbUw2cmVOTVB6YjFlZHRNL25Yck82N1l4NUh0UnNLOUJyTzhhcE5tT3NWdEorLzVEZ1JEN1V0REwvak5GQmdJMzJ4T3EyTzd0N0d6RUp3eHI3VU5QS2ZQTStzRWhQYlBwaTNid1A4L1Bmc3JvVTRDQXViWU5XK1MzWk4xYVBtL0UxTDU3eCtWZXZycjJQNTgzN0p0RnJWT2ZQOFB6M3p2bjZOUjJqTTZ0ckh1ZlhqTmZsMW1HOGFyUEg3REtuenZqOCsxY1BuT0g1RjgvNC9oOXMralAvMlJsZXN3M2pWSnN4Vml0Sm9jODhmTEJwWmY1clJ3Y0JOdG9qcXp2dTdPN05PbWtEOC9YQnBwWDU1bjFna1I1WjNiSFp2MWdIanUyaDFmOGFIUUpnVFQyOWVzZm9FR3ZxbXc3d21wYzEzZFQ1NmZ0OC9yK3Z6dG5IODA2MDBubFduOWxzQmZFWnpiNjZkRC92T1l1ZDZqckgrWFhqZGJsMUdLL2E3REdyNmJqSFdZdndDMXI4amlyM2JiYVNlTlBIcVRabnJGYVNMZmM1ckE5VU4xSG1Bd3QyZW5VSFpUNE05NEhxSmluemdjVTZ2YnBEeW55WXA1ZFd2ekE2Qk1BYXU4L29BR3ZzMnc3d21vOVZENTkza0FXNDdvelBYOFF1ZDdPKzU3VTdmaTlrdkM2M0R1TlZtejFtVlE5dXRoc3hsdVVmcXRmUDhQeE5INmZhbkxGYVNRcDlEdU45MVkxM2R2ZGVOem9Jc05IdVc5MXRaM2Z2MHRGQllNdTlyN3B4WmQ0SEZ1bSsxZDJhdHJVRjV1TWQxVS9tM0djMng3dXJ4K2NtVTVibjdkVXpSNGRZWTE5WlhmOEFyL3VyZVFkWmdDK2U4Zmt2YWI1bDE1SHFCVE8rNW90TzhPdkc2M0xyTUY2MTJXTldzMi9odmt5bnpQRGNUUituMnB5eFdra0tmUTdxdlUxbC9odEhCd0UyMmwvdTdPN2RmV2QzNzhqb0lMRGwzdHRVNXB2M2dVWDZ5K3J1VGQvb0F1Ymo0OVdQTlIyWkErdm8vZFZUcXordWZyVDYvT3JMcWx0WHZ6Y3VGbHZtbFB6NzVMQis0Z0N2K2VmcXNmTU9NbWMzblBINVoxZFBudVAxWDlUc1IwRjg0ejZlWTd3bTZ6SmV0YmxqOXRKV2UySEpnNnRQelBEOFRSMm4ycnl4V2prS2ZRN2lQZFVQN096dXZYbDBFR0NqL2NuTzd0NXZqdzRCVFBOK1pkNEhGdWxQS3ZNK3pOY2wxZTJxZnhrZEJQYnByT281VFhQQ1QxVmZXbjFoMDAwcC83MTZXdlZ2VjNqK00zUERLWXQzZnZYQTBTRTJ3RUZLcktyLzFQUTE2YXFhdFNDdSthNWdQY2g3N1NlejhicmNPb3hYYmU2WXJmS0s3NXB1K25qRURNL2YxSEdxelJ1cmxhUFFaMWJ2YWlyejN6bzZDTERSL21CbmQrLzNSNGNBcG5tL011OERpL1FIbFhrZjV1KzNxNmVQRGdISDhQR21sWXAvMFhUanlkZFVuMTM5Y05PYzhJUk8vSTNySTlWZkx6QWpWRDI2K3ZEb0VCdmd1NnR2UGNEcnpxcHVYMTA0MXpUejg5MEhlTTF6cThmTTRkb3Y2bURsMUg0eUc2L0xyY040WGZhOGJ6M0ErNi95bUgyczZYUHdxcHRsSy9kTkhLZmF6TEZhT1FwOVp2R09wakwvN2FPREFCdnR0M2QyOS83WDZCREFOTzgzblJjSnNDaS9YWm4zWWY3dWw2S1QxWEZlOWJMcVh0V2RxaHRVMTJzNjB1bDNxMGRWYnp2Z2V6KzQ2WnZjc0NqM0hoMWdnL3pPQVYvM0QwM0hiSnczeHl6ejhtM3Q3NHp6Sy91MTZ0Mkh1TzZIcTE5bzlxTWdybFg5NEQ2ZmE3d3V0dzdqVlpzM1pnOXRQYlpJZjFXMU44UHpOMjJjYW5QSGFxVW85Tm12dHplVitlOFlIUVRZV0VlcXUrL3M3djNsNkNEQU5PODMrOWx1QVB0MXBMcDdaZDZIK1h0ZTlhdWpRN0MxTG16NlJ1bjltc3FMYjYwK3MvcWU2dGVyaDFSdnFDNmQwL1UrVWQxL1R1OEZWN1pYdldKMGlBMXkyK3JMRC9qYXAxYmYyK0dPMmJqWElWNTdMRHROeDRMTTZnUFZqVHJZelV3ZmFMb2g2aUE3NmYxUWRZMTlQdGQ0WFc0ZHhxczJiOHhXZlF2M0s3cnZETS9kdEhHcXpSMnJsYUxRWnovZTJsVG12MnQwRUdCalhWcmRiV2QzYjIwblZOZ2diMjBxODgzN3dLSmNXdDJ0TmY1Q0dsYlltNnFmcmk0ZUhZU3RjRW4xMnVwQjFUMnE3Nnl1VzMxNzljdlZBNm96V3Z6SDQ5OVdGeTM0R215bis0d09zR0ZPcXY3MEVLOS9UZlV0VFRzOG5UbkQ2ODVzK3JmbnJ4L2kyc2R6dHdPKzdwMU5uemYvdHYxOW5qelNkRlBVdDFYL2NzQnIvdndNenpWZW4yelZ4NnMyYTh4ZVdmM1RITjl2MFI3UmRFYjdmbXpTT05WbWo5VksyVGx5MXNuWGFUcTNDcTdLbTZ1YjdPenV2WGQwa0JHT25IWHlyTnZnQUxPN3VMcmp6dTdlSTBjSDJSTG1mWTduemRWTnFxMmM5NXQ5K3p0Z2RoZFhkNnpNKzZ2aGV0VkhSb2RnYnM2cXZxdURyUUJiUlErdDdqQTZCUCtmSTlWYm1yNXArNnFqUDc2bTFkbGU5ZUhWejQ0T3dVYjVTUFhGcmViV3h1ditkY3N0cW1jYzhqMnUzclFWK1E4M2xheGZWWDEyOWVsTlkvZkJwczlUejZrZVc1MS93T3U4ci9xQ2ZUenZCNnEvUCtBMXFyNnl1bFgxSDV0K0w1L1g5SHY4UU5OVzc4K3NudEMwdzhsQlhiOTZYZE1xOVZrWXIwKzF5dU5WbXpGbXY5UnNxNzRmVk4zbGdCbXV5cE9xbjV6eE5mZHF0bDJ5Tm1HY2FqdkdhaVVvOURtZU4xWS91TE83OTc3UlFVWlI2TVBDWFZqZGRtZDM3NG1qZzJ3Ujh6N0g4c2FtTHdLMmR0NXYvYjh4QnF2dXdxYnRCWjg0T0FlWHUxNEsvVTF4VWRNMzhsNDRPTWM4S2ZUSGVrZWZYTjd2VlI4YkdlZ0V2aU5ib3pOZmYxWDlQNk5ESE1PNmY5M3l6dXFHMWJtamcrekRmZ3ZpWjFVL3N1QXNoL1YzMVowTzhEcmpOY1pCeDZ2V2Y4ek9xYjd3NkkvN2NlM3EvVTNmODV5WGk2c3ZhYnBKWTc5dTJHeTdNYXo3T05YMmpOVktzT1UreC9LNjZzYmJYT1lEQzNkKzlaUEtmRmdKcjJzNjA4MjhEeXpLK1UxM3pUOXhiQXpZV0wvY1pwWDVMTmQ3cXlkWC82MXB0ZUhuTkswK3ZFMzFaOVVMV3UweXY2YWJEbDQ2T2dRYjQwaU9CbHFrTDI4cUt3K3k4bmhWM2J6Nm1kRWhqdU1IbW5iSk9namp0WHlIR2E5YS96RjdSUHN2aUt0K3F2a1d4RFZ0aXovckdMeXUrb2NabnIvdTQxVGJNMVlyUWFIUFZYbHQwemI3czl6UkFqQ0xjNnRiN3V6dUhYWmJJZUR3WHR1MHpiNTVIMWlVYzZ0YmR2anRCSUdyOWhmVkEwZUhZRzE4c0drcjRQOVIvVVQxUlUzYml2OUU5VCtQL3RxSGg2VTduTDhhSFlDTjhkeW1JeVpZbkZ0WC8zdDBpQlA0NGVyelozaiszMWE3QzhweUdOZXNUdXR3cGFIeFdwNTVqRmV0OTVqTnNuMTcxWjNua09XcS9Qd0JYblBLak05ZjUzR3E3UnFyNFd5NXo1V2RVZDFzWjNmdlE2T0RyQUpiN3NOQ2ZLeTZ4Yzd1M2t0R0I5bFM1bjJ1Nkl6cVpwVjVmMkxlaC9uN1dOUFpnT2I5MVhTOWJMbS83cDdTdFB2RnBZTnpMSUl0OXcvdm85V3J1M3pyL0ZjMWJhVy9xYTVldmExcHhSc2N4cTFhN1YyRk51bnJsbDl2T3N0NDFYeCswOWZMc3hURVZjOXIydW5rb3Jrbk9waWRwaFcwdDUzVCt4bXZ4WnIzZU5YNmpka1oxYmZPOEQ1ZjJ2UnZtMFV0WHY2ZTZtVXpQUC9UcXpPYmRqdWF4YnFOVTIzdldBMWpoVDVYOU9ycUI1WDV3QUo5cE9tbUlkL1VoL0ZlWGYxZ3lueGdjVDdTZE5PUWVSOFc0NHpxOW0xbW1jL3N6cTFlWE4yejZVYUlyMjlhZVhqVDZqOVhqMjJ6eS95cVMxck5iNGF6WHQ3ZGRMTVV5L0UzMVorMFdsdE9mMDdUemxLemxzTTFmYzU5VUt2eisvbno1bHNPRzYvRm12ZDQxZnFOMmYxbmZLODd0dGllODI0elB2L0NEclp6MXJxTlUyM3ZXQTFqaFQ2WGVWWDF3enU3ZTFablhJRVYrakJYSDZ4K2FHZDM3NHpSUWJhY2VaODZPdTluVmVhVm1mZGhmajVZL1ZCVDRjanF1bDdtZ25YMS91bzdtNHFuVFdXRi9yRmQwUFQ1OVZWZHZ2cis5Ym01bytyZlZlOXAvdWV6c2ozK29QcGZvME9jd0NaKzNmS3c2aGVyOHdibitPTHFXZFVORC9rK2oyZ3FsODQvZEtLRHVYcjFsMDJyZmhmQmVNM1hvc2VyMW1QTVB0RjBGTkRaTTd6Zkc1dHVZbHlVajFkZjJIVGo1SDU5ZGRPeExRY3A1OWRobk1wWURXR0ZQbFgvMkxSaTFqZHlnRVY1WC9VRHlueFlDZi9ZdEdMV3ZBOHN5dnVxSDBpWkQ0dHlmdE41NTV0YzVuTzVpNXMrbjU1Vy9YSjFjblhkNnJ1cWUxU25WLytTTXY4eVp6ZXR0b1NEdUtqcDd4ckxkNGZxbjV2K0RUbkt6eHpOY05oeXVPcG5xeGMyRlY3TDlsblYwMXBzT1d5ODVtY1o0MVhyTVdhUGJyYUMrTHRhYkVGYzA3KzVmbWJHMTd5dGVzNEJyN2NPNDFUR2FnaUZQaTlyV3BrL3kxOCtnRm04cS9yK25kMjlONHdPQWt6emZyUDlveHRnRnUrcXZyOHk3OFBpM0tWNnhlZ1FMTVNsVFo4L0g5ejBqZjMvMFBUTnlXOXRXcTExdjZaamsxYmxyTjlWOWRlNXdZR0RlVnoxZ2RFaHR0alhWQytvN2x0OXdSS3ZlLzJtWTBrZTNYUlV5Yng4VjlQdUtmZG9lVDNNSFp0V3dkNThDZGN5WG9lM3pQR3ExUit6VTJkODN6c2ZPTkZzWnQzS3ZhWS80NE5hOVhFcVl6V0VMZmUzMjR1clcrenM3aG4vWTdEbFBoemEyNnFiN3V6dXZYTjBFUDQvNXYzdDllTHFGaG4vNHpIdncrRzhyZWtjU3ZQKytyaGVkbXhaTjM5Yy9mZlJJWlprRzdiY2YxdVhiNW4vcW1xdk9tZG9vczN4cE9ySFI0ZGc3WHgvOVEralErekRObnpkY2tIVDJjWi9YdjNyZ3E3eG5kVnZWTGRyOFFYdWE2ci8wM1RUeU1WemZ1K3JOWDJ0LzN2Vjk4MzV2ZmZMZU8zZktveFhyZDZZdmE3NnhobmUrek9hZG9iN3JJTkZtOW5YTlczTnZsOVhiL3E2K0lzUGVkMVZHNmN5VnNNbzlMZlhpNnBiN3V6dXpYS2V4TlpSNk1PaHZMR3B6SC92NkNCOEV2UCtkbnBSZGN0bU8wZHFHNW4zNGVEZTJGVG1tL2ZYeS9WUzZLK1RSelp0Q2JzdE5xM1FmM2VmZk9iOXEvTDNiNUZ1M0xTNkRmYnJYNnB2R2gxaW43YnA2NVpMbXY0dVA2SHBScDB6RC9GZVYyc2E0eDl0V2htOTZPMmZyOHA3cWdkVVQybmFjZVV3WS9sTlRWL24vMExUT2RDcndIZ2QyeXFPVjYzT21MMmsyYlkrLy9McXJqTTgvN0NlV2IxOHh0ZjhlUFZ0YzdyK3FveFRHYXRoRlByYjZmblZqKzNzN24xaWRKQlZwOUNIQTN0dGRiT2QzYjEvR3gyRVQySGUzejdQcjM2c011K2ZtSGtmRHVhMTFjMHE4Lzc2dVY0S3hYWHg4dW9tMWZtamd5elJPaGY2NzI5YWJYOVplZi9LZkk0YzRUVk54eFhBZnR5OTlkbDJkMXUvYmpuU2RPUEZQeldkNy96YXBsTHJZMGNmNTFRblZkZHVPcTdrODZ1dlBmcjRscVlkR0phMVFuUS8vcTNwM1BiWE5SMjM4cGJxcktiZnh6bE52OS9ySEgxOFZ0TTIzTjlRM2FEcHBxVlZYMDFxdk5acnZHcnp4bXhUR2FjdHBkRGZQcytwZm1KbmQrKzgwVUhXZ1VJZkRtU3YrdUdkM2IyelJnZmhLcG4zdDh0enFwK296UHY3WTk2SDJlMVZQOXowelN6V3ovVlM2SytEZHpWdGhibHQ1enF2UzZGL1Z0UG53aXV1dm4vMzBFUmM1czdWNmFORHNCWStYbjFSNjNQa2hhOWJBR0RMbkRRNkFFdjFyT29uZDNiM3R1bU9mbUM1WGxyZFltZDM3K3pSUVlCcDNtKzdWdklCeS9YU3B2TWZ6ZnV3T09jMDdiU3piV1grcXZwNDA1YTdWeXp2M3pZMEVjZnppT3AvVjE4d09nZ3I3OEd0VDVrUEFHd2hoZjcyZUZwMTY1M2R2UXRHQndFMjFndWJqdlB3UlRDTTk3VHExcFY1SDFpVUZ6YVZqT1o5V0p4THE5czNiYVhKOHAzWHRKWHBaZWZkdjdKNlU5TzRzQjR1Yk5wQy9iK1BEc0xLVzVldDlnR0FMYVhRM3c1UHJuNW1aM2Z2d3RGQmdJMzFyT3BXanZPQWxmRGs2bWVhdm9FSnNBalBxbTZWNHp4ZzBYNjNlc3JvRUZ2aXdxYXpTSzk0NXYzcnFvdEhobUl1N2x2OWwrb2FvNE93c2w3VTlQY2RBR0JsS2ZRMzN4T3IyK3pzN2wwME9naXdzWjdVOUhsR2VRampQYkc2VFdYZUJ4YmxTVTJmWjh6N3NGaW5WWDg1T3NTR3VxUjZRNWVYOTYrcXpzak9ScHZxZzlYRHE3dU5Ec0xLdXMvb0FBQUFKNkxRMzJ5UHJYNTJaM2ZQSGVYQW9qeTZ1b1BQTTdBU0hsdjliRmFTQVl2ejZPb08rVHdEaS9iQzZ1NmpRMnlJSTlWYit1UXo3MTlkZldKa0tKYnVyMUxvYzlYZVh6MWhkQWdBZ0JOUjZHOHVKUnV3YUErdTdyYXp1M2ZKNkNDQWtnMVl1QWMzbFNIbWZWaXN0MVMzem00N0IvV09Qcm04MzZ2T0hobUlsZkF2MVhPcm00ME93c281Tlo5dkFZQTFvTkRmVEErdjdxUmtBeGJvZnRXdjdPenVIUmtkQkpqbS9aUnN3T0xjci9xVnBwV3V3T0o4cFByUjZxelJRZGJFZTd0OHkveFhIbjE4ZUdnaVZ0azlVK2p6eVM2cDdqODZCQURBZmlqME44OURxcnZzN081ZE9qb0lzTEh1dWJPNzkxdWpRd0RWMFhtL011OERpM0xQeXJ5L3VjNnYvdS9vRVB4L25saTllWFNJRmZXaFByVzhmOS9RUkt5YnAxZHZxcjUrZEJCV3hwT3E5NHdPQVFDd0h3cjl6ZktnNmhlVStjQUMvZW5PN3Q1L0hSMENxSTdPK3luemdjWDUwOHE4djluT3IzNW5kQWc0aHNjMTNlVHdxcWF0OU9Fd2psUi9VOTE3ZEJCV3huMUdCd0FBMksrZEkyZWRmTTNxWmFPRGNHZ3ZxbjdUOXRmemRlU3NrLzE1d3VYK2NHZDM3MytNRHNHaG1mYzN3NHVxMzh6MjEvUG16eE11OTRlVmVSK0FUWEt0cGhYWm56VTZDTU85cWZxRzBTRU93ZGN0QUxCbGRrWUhnRlYyNUt5VDN6ZzZBNnlJKysvczd2M2w2QkFBQzJiZWg4bjlLL00rQUp2b0x0WDNqUTdCY0U5dDJnRmtYU24wQVdETEtQUUJBQUFBQUdBOUtQUUJZTXRjYlhRQUFBQUFBQUFBQU9CVEtmUUJBQUFBQUFBQVlBVXA5QUVBQUFBQUFBQmdCU24wQVFBQUFBQUFBR0FGS2ZRQkFBQUFBQUFBWUFVcDlBRUFBQUFBQUFCZ0JTbjBBUUFBQUFBQUFHQUZLZlFCQUFBQUFBQUFZQVVwOUFFQUFBQUFBQUJnQlNuMEFRQUFBQUFBQUdBRktmUUJBQUFBQUFBQVlBVXA5QUVBQUFBQUFBQmdCU24wQVFBQUFBQUFBR0FGS2ZRQkFBQUFBQUFBWUFVcDlBRUFBQUFBQUFCZ0JTbjBBUUFBQUFBQUFHQUZLZlFCQUFBQUFBQUFZQVg5L3dHNHl4aFVCT2RIN1FBQUFBQkpSVTVFcmtKZ2dnPT0iIGZpbHRlcj0idXJsKCNncmVlbikiLz48L3N2Zz4=";
		// src/client/assets/guga-logo-h-green-dark.svg
		var guga_logo_h_green_dark_default = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyMDM2IiBoZWlnaHQ9IjUxMiIgdmlld0JveD0iMCAwIDIwMzYgNTEyIj48dGl0bGU+5ZKV5ZKV5ZiO5ZiOIEFQSSDCtyBTaWduYWwgR3JlZW48L3RpdGxlPjxkZXNjPk9yaWdpbmFsIGJyYW5kIGdlb21ldHJ5IHdpdGggIzAwZmZhMiBhY2NlbnQ7IG5ldXRyYWwgY29sb3JzIGFuZCBhbHBoYSBhcmUgcHJlc2VydmVkLjwvZGVzYz48ZGVmcz48ZmlsdGVyIGlkPSJncmVlbiIgY29sb3ItaW50ZXJwb2xhdGlvbi1maWx0ZXJzPSJzUkdCIiB4PSIwIiB5PSIwIiB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIj48ZmVDb2xvck1hdHJpeCB0eXBlPSJtYXRyaXgiIHZhbHVlcz0iMCAwIDEgMCAwICAwLjAxOTYwNzg0MzEgMSAtMC4wMTk2MDc4NDMxIDAgMCAgMC42MzUyOTQxMTc2IDAgMC4zNjQ3MDU4ODI0IDAgMCAgMCAwIDAgMSAwIi8+PC9maWx0ZXI+PC9kZWZzPjxpbWFnZSB3aWR0aD0iMjAzNiIgaGVpZ2h0PSI1MTIiIGhyZWY9ImRhdGE6aW1hZ2UvcG5nO2Jhc2U2NCxpVkJPUncwS0dnb0FBQUFOU1VoRVVnQUFCL1FBQUFJQUNBWUFBQUNjaUZSYkFBQndYRWxFUVZSNDJ1emRlWmhkVlpubzRjb0VnUWlSb0lBQkpTaUVRU0ZlQWtJemV4VVFRUkN1UUJwa05JMkdRU0pDUUp0QmFhYUdabWlOSUpOR1pwbEJFQkJSTGlDWXk2Q29ZWTZBRUFJU1FpQWtJZlA5dGg3N1VTUkpEV2VmczliZTcvYzg3NTlpMVQ3cjdMWFArcVdxT2pxTU1jWVlZNHd4eGhoampESEdHSlA4ekpneFl5RUFVQytlZ0l3eHhoaGpqREhHR0dPTU1jYVlERWJVQUFCQjN4aGpqREhHR0dPTU1jWVlZNHd4Q1k2b0FRQ0N2akhHR0dPTU1jWVlZNHd4eGhoakVoeFJBd0FFZldPTU1jWVlZNHd4eGhoampESEdKRGlpQmdBSStzWVlZNHd4eGhoampESEdHR09NU1hCRURRQVE5STB4eGhoampESEdHR09NTWNZWWsrQ0lHZ0FnNkJ0ampESEdHR09NTWNZWVk0d3hKc0VSTlFCQTBEZkdHR09NTWNZWVk0d3h4aGhqVElJamFnQ0FvRytNTWNZWVk0d3h4aGhqakRIR21BUkgxQUFBUWQ4WVk0d3h4aGhqakRIR0dHT01NUW1PcUFFQWdyNHh4aGhqakRIR0dHT01NY1lZWXhJY1VRTUFCSDFqakRIR0dHT01NY1lZWTR3eHhpUTRvZ1lBQ1ByR0dHT01NY1lZWTR3eHhoaGpqRWx3UkEwQUVQU05NY1lZWTR3eHhoaGpqREhHR0pQZ2lCb0FJT2diWTB6cHMzQk94emJoV2xySHFqUEdHTlBHQThkdHdyVzBqbFZuakRIR0dGUHA1MnRoQXdBRWZXT01LWGNXenVuWVB5eWtkYXc2WTR3eGJUeHczTjhITHgveWpESEdHR05NMDU2dlBmTUNnTE1lWTR3cGR3UjlRZDhZWTB5dERod0ZmUi95akRIR0dHTk04NTZ2UGZNQ2dMTWVZNHdwZHdSOVFkOFlZMHl0RGh3RmZSL3lqREhHR0dOTTg1NnZQZk1DZ0xNZVk0d3Bkd1I5UWQ4WVkweXREaHdGZlIveWpESEdHR05NODU2dlBmTUNnTE1lWTR3cGR3UjlRZDhZWTB5dERod0ZmUi95akRIR0dHTk04NTZ2UGZNQ2dMTWVZNHdwZHdSOVFkOFlZMHl0RGh3RmZSL3lqREhHR0dOTTg1NnZQZk1DZ0xNZVk0d3Bkd1I5UWQ4WVkweXREaHdGZlIveWpESEdHR05NODU2dlBmTUNnTE1lWTR3cGR3UjlRZDhZWTB5dERod0ZmUi95akRIR0dHTk04NTZ2UGZNQ2dMTWVZNHdwZHdSOVFkOFlZMHl0RGh3RmZSL3lqREhHR0dOTTg1NnZQZk1DUU4zT2VoWk9IZDUzNFp5T2tWQXhxM204VDNjRWZVSGZ0SFg2eGdQQVNLZ1krNzZnajZCdmpESEdHQ1BvQXdBVkRmcHpPdDRqZGxGQm4vRjRMK2dqNkp0My9lRC9IZzlBVkpCOVg5QkgwRGZkZTMvMkR5ZEJpeHppWFdlTU1ZSStBQ0RvZzZBdjZDUG9HMEVmUWQ4SStvSytNWjE3Zjc3WGU0WVcrbTJUMXUwNDF4TEkwQTZDUGdBZzZJT2dMK2dqNkJ0QkgwSGZDUHJZOTQyZ2o2QVBrSmFYNC9iVlY5QUhBQVI5RVBRRmZRUjlJK2dqNkJ0QkgvdStFZlFSOUFIU2NuYVQ5Mi9YRkFBRWZSRDBqYUF2NkJ0Qkh3UjlJK2dMK2tiUUIwRWZvQW1HQy9vQWdLQVBncjZnajZCdkJIMEVmU1BvSStnYlFSOUJIeUF0ajVXd2Y3dXVBQ0RvZzZCdkJIMUIzd2o2SU9nYlFWL1FONEkrQ1BvQVBmUU5RUjhBRVBSQjBCZjBFZlNOb0krZ2J3UjlCSDBqNkNQb0E2UmxRZmlRb0E4QUNQb2c2QXY2Q1BwRzBFZlFONEkrZ3I0UjlCSDBBZEp5ZDBuN3Qyc0xBSUkrQ1BwRzBCZjBqYUFQZ3I0UjlBVjlJK2lEb0EvUUExOFM5QUVBUVI4RWZVRWZRZDhJK2lEb0Mvb0kra2JRUjlBSFNNdXNNRkRRQndBRWZSRDBCWDBFZlNQb2c2QXY2Q1BvRzBFZlFSOGdMVmVYdUgrN3ZnQWc2SU9nYndSOVFkOEkraURvRzBGZjBEZUNQZ2o2QU4zME9VRWZBQkQwUWRBWDlCSDBqYUFQZ3I2Z2o2QnZCSDBFZllDMHZCcTNxMzZDUGdBZzZJT2dMK2dqNkJ0Qkh3UjlRUjlCM3dqNkNQb0FhUmxiOHY3dEdnT0FvQStDdmhIMEJYMGo2SU9nYndSOVFkOEkraURvQTNUREpvSStBQ0RvZzZBdjZDUG9HMEVmQkgxQkgwSGZDUG9JK2dCcGVhb0YrN2ZyREFDQ1BnajZSdEFYOUkyZ0Q0SytFZlFGZlNQb2c2QVAwRVhIQy9vQWdLQVBncjZnajZCdkJIMFE5QVY5QkgwajZDUG9BNlRudzRJK0FDRG9nNkF2NkNQb0cwRWZCSDFCSDBIZkNQb0krZ0JwdWE5Ris3ZHJEUUNDUGdqNlJ0QVg5STJnRDRLK0VmUUZmU1BvZzZBUDBBVmZGdlFCQUVFZkJIMUJIMEhmQ1BvZzZBdjZDUHBHMEVmUUIwakw3TENDb0E4QUNQb2c2QXY2Q1BwRzBBZEJYOUJIMERlQ1BvSStRRnF1YitIKzdYb0RnS0FQZ3I0UjlBVjlJK2lEb0c4RWZVSGZDUG9nNkFOMDBxNkNQZ0FnNklPZ0wrZ2o2QnRCSHdSOVFSOUIzd2o2Q1BxdUpaQ1dxWEY3V2tyUUJ3QUVmUkQwQlgwRWZTUG9nNkF2NkNQb0cwRWZRZCsxQk5MeS9SYnYzNjQ1QUFqNklPZ2JRVi9RTjRJK0NQcEcwQmYwamFBUGdqNUFKMnd1NkFNQWdqNEkrb0krZ3I0UjlFSFFGL1FSOUkyZ2o2QXY2QU5wK1dNYjltL1hIUUFFZlJEMGphQXY2QnRCSHdSOUkrZ0wra2JRQjBFZllBbE9GUFFCQUVFZkJIMUJIMEhmQ1BvZzZBdjZDUHBHMEVmUUYvU0I5QXdWOUFFQVFSOEVmVUVmUWQ4SStpRG9DL29JK2tiUVI5QVg5SUcwL0xwTis3ZHJEd0NDUGdqNlJ0QVg5STJnRDRLK0VmUUZmU1BvZzZBUHNCaUhDdm9BZ0tBUGdyNmdqNkJ2QkgwUTlBVjlCSDBqNkNQb0MvcEFXdWFFOXduNkFJQ2dENEsrb0krZ2J3UjlFUFFGZlFSOUkrZ2o2QXY2UUZwdWJ1UCs3Zm9EZ0tBUGdyNFI5QVY5SStpRG9HOEVmVUhmQ1BvZzZBTXN3aDZDUGdBZzZJT2dMK2dqNkJ0Qkh3UjlRUjlCM3dqNkNQcUNQcENXYWFHL29BOEFDUHJRaHFBZi83dXp3M09VYm9vMTJuTFdYZG91RlBTaDlVRS8vbmRuaCtjbzNSUnJ0T1dzdTdSZEtPZ2o2QXY2UU5ZdWF2UCs3VFVBQUVFZmFoMzBMM1B0Z0RiWVQ5Q0h0Z1Q5eTF3N29BMzJFL1FSOUFWOUlHdGJDL29BZ0tBUGdqNVFIMitIZ1lJK0NQcEFMYndkQmdyNkNQcUNQcEN0NStOVzFFdlFCd0FFZlJEMGdmcTRzY1VmL0FWOUJIMUJIMmlmR3pzU0drRWZRUitneTA1SllQLzJPZ0NBb0ErQ1BrQUxqUkQwUWRBSGFtT0VvSStnTCtnRFdWdFAwQWNBQkgwUTlJSDZtQkVHQ1BvZzZBTzFVTXdBUVI5Qlg5QUhzdlZ3SXZ1MzF3SUFCSDBROUFGYTVNZHQrT0F2NkNQb0MvcEFlL3k0STdFUjlCSDBBYnBrdEtBUEFBajZJT2dEOWJLcm9BK0NQbEFidXdyNkNQcUNQcEN0ZVdGbFFSOEFFUFJCMEFmcTQ0M1FYOUFIUVIrb2hUZENmMEVmUVYvUUI3SjFXMEw3dDljREFBUjlFUFFCV3VDU05uM3dGL1FSOUFWOW9QVXU2VWh3QkgwRWZZQk8yMHZRQndBRWZSRDBnWHI1cktBUGdqNVFHNThWOUVIUUI3STFQU3dyNkFNQWdqNEkra0I5dkxadzZ2QitnajRJK2tBdHZCYTNuSDZDUGdqNlFMYkdKYlovZTAwQVFOQUhRUitnWkJlMjhZTy9vSStnTCtnRHJYVmhSNklqNkNQb0EzVEtwd1Y5QUVEUUIwRWZxSmRQQ2ZvZzZBTzE4U2xCSHdSOUlGdVQ0dGJUVzlBSEFBUjlFUFNCK25oNTRkVGhmUVI5RVBTQlduZzViamQ5QkgwUTlJRnNuWjdnL3UxMUFRQkJId1I5Z0JLTmJmTUhmMEVmUVYvUUIxcG5iRWZDSStnajZBTXMwUWFDUGdBZzZJT2dEOVRMRm9JK0NQcEFiV3doNklPZ0QyVHIwVVQzYjY4TkFBajZJT2dEbE9TRmhWT0g5eEwwUWRBSGF1R0Z1TlgwRXZSQjBBZXlkYVNnRHdBSStpRG9BL1Z5WmdJZi9BVjlCSDFCSDJpTk16c1NIMEVmUVI5Z2tlYUh3WUkrQUNEb2c2QVAxTXZHZ2o0SStrQnRiQ3pvZzZBUFpPdk9oUGR2cnc4QUNQb2c2QU9VWUdJaUgvd0ZmUVI5UVI4bzM4U09ERWJRUjlBSFdLUjlCWDBBUU5BSFFSK29sMU1FZlJEMGdkbzRSZEFIUVIvSVZqSHZFZlFCQUVFZkJIMmdYb1lKK2lEb0E3VXhUTkFIUVIvSTF1V0o3OTllSXdBUTlFSFFCMml5eHhQNjRDL29JK2dMK2tDNUh1L0laQVI5QkgyQTVuMitFUFFCQUVFZkJIMGdYeWNJK2lEb0E3VnhncUFQcFFiOUQ0UjFhSm4xR3I5KzNCb3UxMGJXV2pyaVZ0TmIwQWNBQkgwUTlJRjZXVWZRQjBFZnFJMTFCSDBvTCtpYmx0OG5obG03cFh2R1NqT0NQZ0FnNkNQb0MvcEErL3cyc1EvK2dqNkN2cUFQQ0phQ1B0NGZwclAzaWNPczNkSmRaYVVaUVI4QUVQUVI5QVY5b0gyT0VmUkIwQWRxNDVqTWdvQ2dqNkJ2bG5TZnVOcmFMZDNYclRRajZBTUFnajZDdnFBUHRNOGFnajRJK2tCdHJKRlpFQkQwRWZUTmt1NFRrNjNkMG0xbHBSbEJId0FROUJIMEJYMmdQY1luK01GZjBFZlFGL1NCY296UE1BZ0krZ2o2Wm5IM2lLSFdiZW5tRjUvUnJEWWo2QU1BZ2o2Q3ZxQVB0TWZYQkgwUTlJSGErRnFHUVVEUVI5QTNpN3RIZk1tNkxkMEVLODBJK2dDQW9JK2dMK2dEN2JFZ3JDYm9nNkFQMU1LQ3NGcUdRVURRUjlBM2k3dEgvTWk2TGQwNEs4MEkrZ0NBb0krZ0wrZ0Q3WEZQb2gvOEJYMEVmVUVmYUw1N01nMENnajZDdmxuY1BlSlo2N1owaDFocFJ0QUhBQVI5QkgxQkgyaVBReEw5NEMvb0krZ0wrb0FnSStnajZKc2wzUjlXczJaYlloT3J6UWo2QUlDZ2o2QXY2QU90Tnkrc0pPaURvQS9Vd3J5d1VxWkJRTkJIMERlTHVqL3NaYzJXYms3b2I3VVpRUjhBRVBRUjlBVjlvUFh1VFBpRHY2Q1BvQy9vQTgxMVo4WkJRTkJIMERlTHVqK2NaODJXN21FcnpRajZBSUNnajZBdjZBUHRNVkxRQjBFZnFJMlJHUWNCUVI5QjN5enEvakRCbWkzZDk2MDBJK2dEQUlJK2dyNmdEN1RlbkRCSTBBZEJINmpOcjBzZWxIRVFFUFFSOU0yNzNSdFdEQXVzV2Y4Z3pBajZBSUNnRDRJK1VFVzNKUDdCWDlCSDBCZjBnZWE1SmZNZ0lPaVRjOUR2MVhpMnBmbjJ0RjViWWpOckxSL0ZQVWZRQndBRWZSRDBnV3JZUjlBSFFSK29qWDBFZldoUDBJLy8zbXF1S2RCQ2F3cjZBSUNnRDRJK2tMOVpZVGxCSHdSOW9CWm1oZVVFZlJEMEFVRmYwQWNBQkgwUTlJRThYSi9Cd2IyZ2o2QXY2QVBOY1gxSDVpUG9JK2dEQ1BvQWdLQmZkWWVFZFZyRTlSYjBnZlR0SWVoWDJpRmhuUlp4dlFWOUlIMTdDUHFWdGx0Y29yN040Rm9LK29DZ0wrZ0RBSUorKzN5K1ZROXFycldnRHlUdnJiQ3NvRjlwbjNkQUkrZ0ROTHdWbGhYMDdmdjJkVUVmRVBRRmZRQkEwQmYwQlgxQkg4akRsWmtjM0F2NmdyNmdMK2dEUFhkbFJ3VkcwQmYwQlgwQVFSOEFFUFFGZlVGZjBBZnFZaGRCMzhHK0F4cEJINmlOWFFSOSs3NTlYZEFIQkgxQkh3QVE5QVY5UVYvUUIvSXdiZUhVNFVzTCtnNzJIZEFJK2tBdFRJdGJ5TktDdm4zZnZpN29BNEsrb0E4QUNQcUN2cUF2NkFONUdKZlJ3YjJnTCtnTCtvSSswRFBqT2lveWdyNmdMK2dEQ1BvQWdLQXY2QXY2Z2o3Z25pUG9POWgzUUNQb0E3Vy81d2o2Z2o2Q1BpRG8yMWNBQUVGZjBFZlFCMXB2eXNLcHcvc0srZzcySGRBSStrQXRUSW5iUjE5QjM3NXZYeGYwQVVGZjBBY0FCSDFCWDlBWDlJRThuSi9ad2IyZ0wrZ0wrb0krMEgzbmQxUm9CSDFCWDlBSEVQUUJBRUZmMEJmMEJYMmc2ajRwNkR2WWQwQWo2QU8xOFVsQjM3NXZYeGYwQVVGZjBBY0FCSDFCWDlBWDlJRThURjQ0ZFhodlFkL0J2Z01hUVIrb2hjbHg2K2d0Nk52MzdldUNQaURvQy9vQWdLQXY2QXY2Z2o2UWgrOWtlSEF2NkF2NmdyNmdEM1RQZHpvcU5vSytvQy9vQXdqNkFJQ2dMK2dMK29JK1VHV2JDZm9POWgzUUNQcEFiV3dtNk52MzdldUNQaURvQy9vQWdLQXY2QXY2Z2o2UWgrY1hUaDNlUzlCM3NPK0FSdEFIYXVINXVHMzBFdlR0Ky9aMVFSOFE5QVY5QUVEUUYvUUZmVUVmeU1NWm1SN2NDL3FDdnFBdjZBTmRkMFpIQlVmUUYvUUZmUUJCSHdBUTlBVjlRVi9RQjZwcXVLRHZZTjhCamFBUDFNWndRZCsrYjE4WDlBRkJYOUFIQUFSOVFWL1FGL1NCUER5ZDhjRzlvQy9vQy9xQ1B0QTFUM2RVZEFSOVFWL1FCeEQwQVFCQlg5QVg5QVY5b0lwT0V2UWQ3RHVnRWZTQjJqaEowTGZ2MjljRmZVRFFGL1FCQUVGZjBCZjBCWDBnSCtzTCtnNzJIZEFJK2tCdHJDL28yL2Z0NjRJK0lPZ0wrZ0NBb0Mvb0MvcUNQcENIQ1prZjNBdjZncjZnTCtnRG5UZWhvOElqNkF2NmdqNkFvQThBQ1BxQ3ZxQXY2QU5WYzV5ZzcyRGZBWTJnRDlUR2NZSytmZCsrTHVnRENQb0FnS0F2NkF2NmdqNlFqNkdDdm9OOUJ6U0NQbEFiUXdWOSs3NTlYZEFIRVBRQkFFRmYwQmYwQlgwZ0Q0OVU0T0JlMEJmMEJYMUJIK2ljUnpvcVBvSytvQy9vQXdqNkFJQ2dMK2dMK29JK1VDVmpCSDBIK3c1b0JIMmdOc1lJK3ZaOSs3cWdEeURvQXdDQ3ZxQXY2QXY2UUQ2R0NQb085aDNRQ1BwQWJRd1I5TzM3OW5WQkgwRFFCd0FFZlVGZjBCZjBnVHc4VUpHRGUwRmYwQmYwQlgxZ3lSN29xTUVJK29LK29BOGc2QU1BZ3I2Z0wrZ0wra0JWSEM3b085aDNRQ1BvQTdWeHVLQnYzN2V2Qy9vQWdqNEFJT2dMK29LK29BL2tZWDRZTE9nNzJIZEFJK2dEdFRBL0RCYjA3ZnYyZFVFZlFOQUhBQVI5UVYvUUYvU0JQTnhkb1lON1FWL1FGL1FGZldEeDd1Nm95UWo2Z3I2Z0R5RG9Bd0NDdnFBdjZBdjZRQldNRXZRUjlBVjlvRFpHQ2ZvSStvSStnS0FQQUFqNmdyNmdMK2dEZVpnYjNpL29JK2dMK2tBdHpBM3ZGL1FSOUFWOUFFRWZBQkQwQlgxQlg5QUg4bkJIeFE3dUJYMUJYOUFYOUlGRnU2T2pSaVBvQy9xQ1BvQ2dEd0FJK29LK29DL29BN2s3VU5CSDBCZjBnZG80VU5CSDBCZjBBUVI5QUVEUUYvUUZmVUVmeU1QczhGNUJIMEZmMEFkcVlYWVJ1QVY5QkgxQkgwRFFCd0FFZlVGZjBCZjBnVHpjWE1HRGUwRmYwQmYwQlgzZzNkM2NVYk1SOUFWOVFSOUEwQWNBQkgxQlg5QVg5SUdjN1Mzb0krZ0wra0J0N04xUnN4SDBCWDFCSDBEUUJ3QUVmVUZmMEJmMGdWek5MUFpJUVI5Qlg5QUhhbUZtc1VjSytnajZnajZBb0E4QUNQcUN2cUNmY05BM0xWdlArMXVqcldYVkdVRmYwQmYwVFJ2dk8vdGJveTMra0dlTW9DL29DL29BZ2o0QUlPZ2o2QXY2UnRBWDlJMmc3MkRmQVkyZ2J3UjlRZDhJK3ZaOSs3cWdEd2o2Z2o0QUlPZ0wrcTYxb0Mvb0krZ2JRVi9RUjlBWDlCSDBqYUF2NkF2NmdqNGc2QU1BZ2o2Q3ZxQnZCSDFCM3dqNkNQcUN2aEgwQlgwajZOdjM3ZXVDUG9DZ0R3QUkrb0srb0Mvb0Mvb0kra2JRRi9RZDBBajZnajZDdmhIMEJYMUJYOUFIQkgzN0NnQWc2QXY2Z3I0UjlBVjlJK2dqNkF2NlJ0QVg5STBSOUFWOVFSOUEwQWNBQkgxQlg5QVg5STJnTCtnYlFkL0J2Z01hUVYvUXQwNEZmU1BvQy9vSSt1bjZJcFZrYlF2NkFJQ2dqNkF2NkJ0Qlg5QTNncjZEZlFjMGdyNFI5QVY5SStqYjkrM3JncjU5d3lSNGo3ZStCWDBBUU5CSDBCZjBqYUF2NkJ0QjM4RytBeHBCM3dqNndvd1I5TzM3OW5WQjM3NWhCSDFCMzJzTEFBajZncjdyTGVnTCtnajZSdEFYOUJIMEJYMkVHU1BvQy9xQ3ZxQnYzekR1UFlJK0FDRG9JK2dMK2tiUUYvU05vSStnTCtnYlFWK1lNWUsrZmQrK0x1amJONHlnajZBUEFBajZncjZnTCtnTCtnajZSdEFYOUIzUUNQcUNQc0tNRWZRRmZVRmYwTGR2R1BjZVFkOXJDd0FJK29LK29HOEVmVUhmQ1BvSStvSytFZlNGR2VQOUtlZ0wrb0krOWcxQkgwRWZBQkQwQlgxQlg5QTNncjZnYndSOUIvc09hQVI5UVI5aHhnajZncjZnTCtqYk40em9LK2g3YlFFQVFWL1FSOUFYOUJIMGphQXY2QXY2UnRBWFpvd1I5QVY5UVIvN2hxQ1BvQThBQ1BvSStvSytFZlFGZlNQb085aDNRQ1BvRzBGZm1ER0N2bjNmdmk3bzJ6ZU1vQy9vZTIwQkFFRmYwRWZRRi9RUjlJMmdMK2dqNkF2NkNETkcwQmYwQlgxQjM3NWgzSHNFZlFCQTBFZlFGL1NOb0Mvb0cwRWZRVi9RTjRLK01HTUVmZnUrZlYzUXQyOFlRUjlCSHdBUTlBVjlRVi9RRi9RUjlJMmdMK2c3b0JIMEJYMkVHU1BvQy9xQ3ZxQnYzekR1UFlLKzF4WUFFUFFGZlVIZkNQcUN2aEgwRWZRRmZTUG9Dek5HMFBlZUVmUUZmZnVHRWZRUjlBRUFRVi9RRi9RRmZTUG9DL3BHMEhldzc0QkcwQmYwRVdhTW9DL29DL3FDZnBLdW9wS3NiVUVmQUJEMEVmUUZmU1BvQy9wRzBIZXc3NEJHMERlQ3ZxQnZCSDM3dm4xZDBBY0VmWjhYQVFCQlg5QjN2UVY5UVI5QjN3ajZnajZDdnFDUG9HOEVmVUZmMEJmMEFVRWZBQkQwRWZRRmZTUG9DL3BHMEVmUUYvU05vQy9vRzBIZnZtOWZGL1FCQkgwQVFOQVg5QVY5UVYvUVI5QTNncjZnNzRCRzBCZjBFZlNOb0Mvb0MvcUNQaURvMjFjQUFFRmYwQmYwamFBdjZCdEJIMEZmMERlQ3ZxQnZ2RDhGZlVGZjBBY1E5QUVBUVYvUUYvUUZmU1BvQy9wRzBIZXc3NEJHMEJmMEVmU05vQy9vQy9xQ1BpRG8yMWNBQUVGZjBFZlFGL1FSOUkyZ0wrZ0wra2JRRi9TTkVmUUZmVUVmYXV3aDEwRFFCd0FFZlFSOVFkOEkrb0srRWZRZDdEdWdFZlNOb0Mvb0cwSGZ2bTlmRi9RaFBZZTZCb0krQUNEb0krZ0wra2JRRi9TTm9POWczd0dOb0c4RWZVSGZDUHIyZmZ1Nm9BOXBtUjBHdVE2Q1BnQWc2Q1BvQy9wRzBCZjBqYUR2WU44QmphQnZCSDFCM3dqNjluMzd1cUFQYWJuR3ZVZlFCd0FFZlFSOVFkOEkrb0srRWZRZDdEdWdFZlNOb0Mvb0cwSGZ2bTlmRi9RaFBUdTY5d2o2QUlDZ2o2QXY2QnRCWDlBM2dyNkRmUWMwZ3I0UjlBVjlJK2piOSszcmdqNms1YVY0ZS9SeDd4SDBBUUJCSDBGZjBEZUN2cUJ2QkgwSCt3NW9CSDBqNkF2NlJ0QzM3OXZYQlgxSXkrbnVQWUkrQUNEb0krZ0wra2JRRi9TTm9POWczd0dOb0c4RWZVSGZDUHIyZmZ1Nm9BL3BXYys5UjlBSEFBUjlCSDFCM3dqNmdyNFI5QjNzTzZBUjlJMmdMK2diUWQrK2IxOFg5Q0V0NDkxN0JIMEFRTkJIMEJmMGphQXY2QnRCMzhHK0F4cEIzd2o2Z3I0UjlPMzc5blZCSDlJenlyMUgwQWNBQkgwRWZVSGZDUHFDdmhIMEhldzdvQkgwamFBdjZCdEIzNzV2WHhmMElTMXZoeFhjZXdSOUFFRFFSOUFYOUkyZ0wrZ2JRZC9CdmdNYVFkOEkrb0srRWZUdCsvWjFRUi9TY3BWN2o2QVBBQWo2Q1BxQ3ZoSDBCWDBqNkR2WWQwQWo2QnRCWDlBM2dyNTkzNzR1NkVNR3o4T3VpYUFQQUFqNkNQcUN2aEgwQlgwajZEdllkMEFqNkJ0Qlg5QTNncjU5Mzc0dTZFTjdUWXEzUkIvM0hrRWZBQkQwRWZRRmZTUG9DL3BHMEhldzc0QkcwRGVDdnFCdkJIMzd2bjFkMEllMG5PcmVJK2dEQUlJK2dyNmdid1I5UWQ4SStnajZncjRSOUFWOUkramI5KzNyZ2o2a1oyMzNIa0VmQUJEMEVmUUZmU1BvQy9wRzBFZlFGL1NOb0Mvb0cwSGZ2bTlmRi9RaExRKzQ5d2o2QUlDZ2o2QXY2QnRCWDlBM2dqNkN2cUJ2QkgxQjN3ajY5bjM3dXFBUDZUbkl2VWZRQndBRWZRUjlRZDhJK29LK0VmUVI5QVY5SStnTCtrYlF0Ky9iMXdWOVNNdXNNTkM5UjlBSEFBUjlCSDFCM3dqNmdyNFI5QkgwQlgwajZBdjZSdEMzNzl2WEJYMUl5eFh1UFlJK0FDRG9JK2dMK2tiUUYvU05vSStnTCtnYlFWL1FONEsrZmQrK0x1aERlcloxN3hIMEFRQkJIMEZmMERlQ3ZxQnZCSDBFZlVIZkNQcUN2aEgwN2Z2MmRVRWYwdkpDdkExNnUvY0krZ0NBb0krZ0wrZ2JRVi9RTjRJK2dyNmdid1I5UWQ4SSt2WjkrN3FnRDJrNTJiMUgwQWNBQkgwRWZVSGZDUHFDdmhIMEVmUUZmU1BvQy9wRzBMZnYyOWNGZlVqUFd1NDlnajRBSU9najZBdjZSdEFYOUkyZ2o2QXY2QnRCWDlBM2dyNTkzNzR1NkVOYTduUHZFZlFCQUVFZlFWL1FONEsrb0c4RWZRUjlRZDhJK29LK0VmVHQrL1oxUVIvU005SzlSOUFIQUFSOUJIMUIzd2o2Z3I0UjlCSDBCWDBqNkF2NlJ0QzM3OXZYQlgxSXk4eXd2SHVQb0E4QUNQb0krb0srRWZRRmZTUG9JK2dMK2tiUUYvU05vRy9mdDY4TCt2WU5rKzg5M3ZvVzlBRUFRUjlCWDlBM2dyNmdid1I5Qi9zT2FBUjlJK2dMTTBiUXQrL2Ixd1Y5KzRZUjlBVjlyeTBBSU9nTCtxNjNvQy9vSStnYlFWL1FSOUFYOUJGbWpLQXY2QXY2Z3I1OXc3ajNDUG9BZ0tDUG9DL29HMEZmMERlQ1BvSytvRzhFZldIR0NQcjJmZnU2b0cvZk1JSStnajRBSU9nTCtvSytvQy9vSStnYlFWL1FkMEFqNkF2NkNETkcwQmYwQlgxQjM3NWgzSHNFZmE4dEFDRG9DL3FDdmhIMEJYMGo2Q1BvQy9wRzBCZG1qUGVub0Mvb0MvcllOd1I5QkgwQVFOQVg5QVY5UWQ4SStvSytFZlFkN0R1Z0VmUUZmWVFaSStnTCtvSytvRy9mTUtLdm9PKzFCUUFFZlVFZlFWL1FSOUEzZ3I2Z0wrZ2JRVitZTVViUUYvUUZmZXdiZ2o2Q1BnQWc2Q1BvQy9wRzBCZjBqYUR2WU44QmphQnZCSDFoeGdqNjluMzd1cUJ2M3pDQ3ZxRHZ0UVVBQkgxQkgwRmYwRWZRTjRLK29JK2dMK2dqekJoQlg5QVg5QVY5KzRaeDd4SDBBUUJCSDBGZjBEZUN2cUJ2QkgwRWZVSGZDUHJDakJIMDdmdjJkVUhmdm1FRWZRUjlBRURRRi9RRmZVRmYwRWZRTjRLK29PK0FSdEFYOUJGbWpLQXY2QXY2Z3I1OXc3ajNDUHBlV3dCQTBCZjBCWDBqNkF2NlJ0QkgwQmYwamFBdnpCaEIzM3RHMEJmMDdSdEcwRWZRQndBRWZVRmYwQmYwamFBdjZCdEIzOEcrQXhwQlg5QkhtREdDdnFBdjZBdjZTYnFLU3JLMkJYMEFRTkJIMEJmMGphQXY2QnRCMzhHK0F4cEIzd2o2Z3I0UjlPMzc5blZCSHhEMGZWNEVBQVI5UWQvMUZ2UUZmUVI5SStnTCtnajZnajZDdmhIMEJYMUJYOUFIQkgwQVFOQkgwQmYwamFBdjZCdEJIMEZmMERlQ3ZxQnZCSDM3dm4xZDBBY1E5QUVBUVYvUUYvUUZmVUVmUWQ4SStvSytBeHBCWDlCSDBEZUN2cUF2NkF2NmdLQnZYd0VBQkgxQlg5QTNncjZnYndSOUJIMUIzd2o2Z3I3eC9oVDBCWDFCSDBEUUJ3QUVmVUZmMEJmMGphQXY2QnRCMzhHK0F4cEJYOUJIMERlQ3ZxQXY2QXY2Z0tCdlh3RUFCSDFCbjJZRy9manZqS0FVNTFtakxXZmRsV056UWQvQnZnT2E2Z1Q5K08rTW9CVG5XYU10WjkyVlkzTkIzNzV2WHhmMElSTVB1UWFDUGdBZzZDUG8xeVhvdTViQTRsd3I2RHZZZDBCVHFhRHZXZ0tMYzYyZ2I5KzN2d2o2a0lsRFhRTkJId0FROUJIMEJYMEFRZC9CdmdNYVFSOFE5QVY5Kzc3OVJkQ0h0TXdPZzF3SFFSOEFFUFFSOUFWOUFFSGZ3YjRER2tFZkVQUUZmZnUrL1VYUWg3UmM0OTRqNkFNQWdqNkN2cUFQSU9nNzJIZEFJK2dEZ3I2Z2I5KzN2d2o2a0o0ZDNYc0VmUUJBMEVmUUYvUUJCSDBIK3c1b0JIMUEwQmYwN2Z2MkYwRWYwdkpTdkQzNnVQY0krZ0NBb0krZ0wrZ0RDUG9POWgzUUNQcUFvQy9vMi9mdEw0SStwT1YwOXg1Qkh3QVE5QkgwQlgwQVFkL0J2Z01hUVI4UTlBVjkrNzc5UmRDSDlLem4zaVBvQXdDQ1BvSytvQThnNkR2WWQwQWo2QU9DdnFCdjM3ZS9DUHFRbHZIdVBZSStBQ0RvSStnTCtnQ0N2b045QnpTQ1BpRG9DL3IyZmZ1TG9BL3BHZVhlSStnREFJSStncjZnRHlEb085aDNRQ1BvQTRLK29HL2Z0NzhJK3BDV3Q4TUs3ajJDUGdBZzZDUG9DL29BZ3I2RGZRYzBnajRnNkF2NjluMzdpNkFQYWJuS3ZVZlFCd0FFZlFSOVFSOUEwSGV3NzRCRzBBY0VmVUhmdm05L0VmUWhnK2RoMTBUUUJ3QUVmUVI5UVI5QTBIZXc3NEJHMEFjRWZVSGZ2bTkvRWZTaHZTYkZXNktQZTQrZ0R3QUkrZ2o2Z2o2QW9POWczd0dOb0E4SStvSytmZC8rSXVoRFdrNTE3eEgwQVFCQkgwRmYwQWNROUJIMEJYMUEwQmYwN2Z2MkYwRWYwck8yZTQrZ0R3QUkrZ2o2Z2o2QW9JK2dMK2dEZ3I2Z2I5KzN2d2o2a0pZSDNIc0VmUUJBMEVmUUYvUUJCSDBFZlVFZlFOQzM3OXRmQkgxSXowSHVQWUkrQUNEb0krZ0wrZ0NDUG9LK29BOGc2TnYzN1MrQ1BxUmxWaGpvM2lQb0F3Q0NQb0srb0E4ZzZDUG9DL29BZ3I1OTMvNGk2RU5hcm5EdkVmUUJBRUVmUVYvUWR4MEJRUjlCWDlBSEVQVHQrL1lYUVIvU3M2MTdqNkFQQUFqNkNQcUN2dXNJQ1BvSStvSStnS0J2MzdlL0NQcVFsaGZpYmREYnZVZlFCd0FFZlFSOVFkOTFCQVI5QkgxQkgwRFF0Ky9iWHdSOVNNdko3ajJDUGdBZzZDUG9DL3F1T3lEb0krZ0wrZ0NDdm4zZi9pTG9RM3JXY3U4UjlLbUViUko5UnJ6YmE5T0dXR2YrTnIzamV2UVB5NFVWd3lwaDliQisyQ3JzSFBZTG80dC80Qll1Q2I4TVQ0ZFoxbEs5MXFLZ2o2QXY2THZ1Z0tDUG9DL29Bd2o2OW4zN2k2QVBxYm5QdlVmUXB4S2VpcGV6VjZMUGlIdDZmVVRVakQvanJGejhZNWx3Y1BodXVDdThZbzBKK29LK29DL29DL3FBb0Mvb085ajNNQ3JvQTRLK29HL2Z0NzhJK3RBS0k5MTdCSDBxWVV6Q2o0bExDYUFpYWdVLys2emUrTWNxWjRjSHd0dlduYUF2NkF2NmdyNmdEd2o2Z3I2RGZRK2pnajRnNkF2NjluMzdpNkFQelRRekxPL2VJK2lUdlRsaHBjU2ZFMC8xT29tb0ZRLzh5NFFkd2puaGNXdFEwQmYwQlgxQlg5QUhCSDFCMzhHK2gxRkJIeEQwQlgxQlg5QVg5QjNhR2dmY2dyN1hsc0kxR2R4RDFnZ0x2RmIyNHhydG14OEtoeFovMnFidWE5L3pqcUF2NkF2TGdqNGc2QXY2RHZZOWpBcjZnS0F2NkF2NmdyNmc3OURXK0V3aDZIdHQ2Mnk3VE80anQzbXQ3TWMxM1VPTDU4d2p3a1BXb3VjZFFWL1FGNVlGZlVEUUYvUUZmUWMwZ2o0ZzZBdjZncjZnTCtnN3REVStVd2o2WHR2NmVEWmV4dDZaM0VkMjhYclpqKzJuTXpZTUY0YTNyRVhQTzRLK29DOHNDL3FBb0Mvb0Mvb09hQVI5UU5BWDlBVjlRVi9RZDJocjNIc0VmYTl0dFIyYjBhMmtUM3k5TDNyTjdNZm1ML2ZlZ2VHd01ORmE5THdqNkF2NndyS2dEd2o2Z3I2Zzc0QkcwQWNFZlVGZjBCZjBCWDJIdHNhOVI5RDMybGJQdkxCcVp2ZVNFN3h1OW1QekQ5TTNYcTk5d3VQV29qMVIwQmYwaFdWQkh4RDBCWDFCSDBFZkVQUUZmVUZmMEJmMEhkb2E5eDVCMzJ0YkhUZGxlQzladGZFUEVieCs5bVB6ajlNN1hyZmR3eFBXb2oxUjBCZjBoV1ZCSHhEMEJYMUJIMEVmRVBRRmZVRmYwQmYwSGRvYTl4NUIzMnVidjUweXZaL2M0TFd6SDV0RlR0L0dyK0ovelZxMEp3cjZncjZ3TE9nRGdyNmdMK2dqNkFPQ3ZxQXY2QXY2Z3I2QVlOeDdCSDJ2UjU1ZWpKZXZUNmIzaysyOWZ2WmpzOFQzeVFyaDdDcjhSZ3ZQTzRLK29DOHNDL3FBb0Mvb085ajNNQ3JvQTRLK29DL29DL3FDdmtOYjR6T0ZvTysxclpzVE03Nmw5SXF2LzQ5ZVEvdXg2ZFE5ZW5qNG5iVm9UeFQwQlgwRWZVRFFGL1FGZlFSOVFOQVg5QVY5UWQ4MUZSQ01lNCtnVHg3bWg5VXp2NmNjN1hXMEg1dE9UNzk0VGI4VjVsaUw5a1JCWDlCSDBBY0VmVUZmMEVmUUJ3UjlRVi9RRi9RUkVJeDdqNkJQMm02cndEMWxwVERiYTJrL05sMTYzMndZSmxxTDlrUkJYOUJIMEFjRWZVRmYwRWZRQndSOVFWL1FGL1FSRUl4N2o2QlB1bmFyeUgzbFNxK2wvZGgwNnpQWGpkYWlQVkhRRi9RUjlBRkJYOUFYOUFWOTF4MFE5QVY5UVYvUVIwQXc3ajJDUHVsNU9WNjJmaFc1cjJ6dDliUWZtMjYvZjQ1cy9Qa05hOUdlS09nTCtnajZnS0F2NkF2NmdyN3JEZ2o2Z3I2Z0wrZ2pJQWdIMXJhZ1R5Sk9xOWk5NVhHdnFmM1lkUHY5OC9rdzAxcTBKd3I2Z2o2Q1BpRG9DL3FDdnFEdnVnT0N2cUF2NkF2NkNBaWlnZlV0Nk5OK0MxSmFPMDFhZjRkN1hlM0hwa2Z2b1g4SlU2eEZlNktnTCtnajZBT0N2cUF2NkF2NnJqc2c2QXY2Z3I2Z2o0QWc2Q1BvMDE1M1ZmRGVza0lPUDJGc1B6YUp2NC9XRGk5YWkvWkVRVi9RUjlBSEJIMUJYOUFYOUYxM1FOQVg5QVY5UVovT09KUktzcllGZmRwdlJFVmo1QSs5dG9LKzZmSDdhR2lZYkMzYUV3VjlRVi9RZDkwQlFWL1FGL1FGZmRjZEVQUUZmVUZmMEFjUTlHbTlLZkZ5TFYzUkVMbUoxMWZRTjAxNUwzMDB2R290MmhNRmZVRmYwSGZkQVVGZjBCZjBCWDNYSFJEMEJYMUJYOUFIRVBScHJiTXFIaUovNHpVVzlFMVQza3NmRDI5YWkvWkVRVi9RRi9SZGQwRFFGL1FGZlVIZmRRY0VmVUZmMEJmMEFRUjlXbWU5aWtmSUwzdU5CWDNUdFBmVFRtRyt0V2hQRlBRRmZVSGZkUWNFZlVGZjBCZjBYWGRBMEJmMEJYMUJIMERRcDN6MzFpQkF2aWUxbnlvVzlFM203Nm1qckVWN29xQXY2QXY2cmpzZzZBdjZncjZnNzdvRGdyNmdMK2dMK2dCZGQyRkhRbjhMM2V1UmhYMXJFaURQODFvTCtxYXA3NmtmV1l2MlJFRmYwQmYwWFhkQTBCZjBCWDFCMzNVSEJIMUJYOUFYOUFFNjU0V3d2WGhCRjAwTHk5UWtQZzd6ZWd2NnBxbnZxUUhoU1d2Um5pam9DL3FDdnVzT0NQcUN2cUF2Nkx2dWdLQXY2QXY2Z2o3QTR2MHdEQlF2NklheE5RdVFEM2pOQlgzVDFQZlVSbUdPdFdoUEZQUUZmVUhmZFFjRWZSK1VCSDFCMzNVSEJIMUJYOUFYOUFIKzJhVHdXZkdDSGhoV3MvaTRuOWRjMERkTmYxOGRZeTNhRXdWOVFWL1FkOTBCUWQ4SEpVRmYwSGZkQVVGZjBCZjBCWDJBZjNScHNUZUtGL1RBK0JxR3gyWENWSys5b0crYU9yMWpUVHhzTGRvVEJYMUJYOUIzM1FGQkgwRmYwSGZkQVVGZjBCZjBCWDJBR1RNbWg1M0ZDNXBnWkUxL212aHNyNzJnYjVyK3Z0b2tMTEFXN1ltQ3ZxQXY2THZ1Z0tDUG9DL291KzZBb08rMUZmUUZmYURPcmd5RHhBdWFZSHB4NWxMVDhMaU8xMS9RTjZXOHR5NnlGdTJKZ3I2Z0wraTc3b0NnajZBdjZMdnVnS0R2dFJYMEJYMmdqbDRKdTJXNmYzdjkwblJCemNQakw2MEJRZDgwL1gzMXZqRE5XclFuQ3ZxQ3ZxRHZ1Z09DUG9LK29PKzZBNEkrZ3I2Z0Q5VEoxVVVreVhqLzlocW1hYU9haDhjOXJRRkIzNVR5M3ZxV3RXaFBGUFFGZlVIZmRRY0VmUVI5UWQ5MUJ3UjlCSDFCSDZpRFY4UHVGZGkvdlpZVjMrTXluYVVhdi9uQ2VoRDBUZk0vczAyekZ1MkpncjZnTCtpNzdvQ2dqNkF2Nkx2dWdLQ1BvQy9vQTFWMlhWaXBJdnUzMXpNOUI4dU9mMW1icDFvTGdyN0ovNmYwN1ltQ3ZxQXZMQXY2Z0tBdjZEdlk5ekFxNkFPQ3ZxQXY2QXY2Z2o3UUtxK0Z2U3EyZjN0ZDB6SXpESlFjLzdJMjF3Z0xyQWtSdFF1SzlmSjJlQ1A4T1R3WEhndy9EVDlxaE93dmhrM3IvRDVyZkc2YllTMEsrb0srb0Mvb3UrNkFvSStnTCtpN2pvQ2dqNkF2NkFOVmNsTllwWUw3dDljMkxlT2svSDlZbjdkWkV5SnFTWXI0LzBTNE5Jd3EvZ0ZKemQ1YkYxdUxncjZnTCtnTCtxNDdJT2dqNkF2NnJpTWc2Q1BvQy9wQUZid2U5cTF3MVBFYXAyVXpHZjhmMXVjdTFvU0kya0pGNEQ4amJGQ0Q5OWJHMXFLZ0wrZ0wrb0srNnc0SStnajZncjdyQ0FqNkNQcUNQcEM3VzhQZ2lrY2RyM002SmtqNC96Ujk0cnE4WUcySXFHM3dhT01uOTVlcDhQMy9ZV3RSMEJkbEJIMUIzM1VIQkgwRWZVRWZRTkJIMEJmMGdSeE5Dd2ZXNUNlZ3ZkN3BHSzNmditzYVBjSGFFRkhiNk5YR0dseStndSt0dzZ4RlFWK1VFZlFGZmRjZEVQUVI5QVY5QUVFZlFWL1FCM0p6UjNGUHFGRXM5WnFuNGUyd29uei9ybXQwMVREUEdoRlIyK3lWOEpYaXQwWlU2TDFWUFA4dXNCWUZmUVI5UWQ5MUJ3UjlCSDFCSDBEUVI5QVg5SUVjdkJrT3FtRXM5ZHFuNFFycGZySHI5QVpyUkVSTnhJTmhhSVhlVytPdFJVRWZRVi9RZDkwQlFSOUJYOUFIRVBRUjlBVjlJSFUvRDZ2WE5KUjYvZE93ald5LzJIVzZ2VFVpb2lha21QMHI4dDRhWXkwSytnajZncjdyRGdqNkNQcUNQb0NnajZBdjZBT3BlaXNjSExlQlhqVU9wZFpCK3oxVjV6WFl5ZWtWMTJtaXRTS2lKdWFZQ3V3QjYxdUxnajZDdnFEdnVnT0NQb0srb0E4ZzZDUG9DL3BBaXU0T2EvakpaMnNoQVdQMCtrNnQxYU90RlJFMVFkK3F3RCtXZWMxYUZQUVI5QVY5MXgwUTlCSDBCWDBBUWQrK2IxOFg5SUdVZmxYeVYvMUV0SDBsRVhQQ3lsWmlwOWJxKzhOc2EwWkVUZEFlbWIrM2JyWVdCWDBFZlVIZmRRY0VmUVI5UVI5QTBMZnYyOWNGZlNBRjk0WTFwVkg3U2tLdXNRcTd0RjZ2c0daRTFFVC9mTXU2R2IrdmpyUVdCWDBFZlVIZmRRY0VmUVI5UVI5QTBMZnYyOWNGZmFDZFpvWWo0dTNlV3hLMXJ5Um1PNnV3Uyt0MUsydEdSRTNVTHpKK1gyMXBMUXI2Q1BxQ3Z1c09DUG9JK29JK2dLQnYzN2V2Qy9wQXU5d2Zoa3FoOXBVRVBlc2ZtWFJyelQ1bTdZaW9pZG85MC9mVUlHdFIwRWZRRi9SZGQwRFFSOUFYOUFFRWZmdStmVjNRQjFwdFZoZ2ptTnBYRW5hc0ZkaXROZnRWYTBkRVRkU2pHYit2Smx1TGdqNkN2cUR2dWdPQ1BvSytvQThnNk52MzdTK0NQdEFxNDJkay9QZU14WXRhbUJkV3RRSzcvY3c1MHhvU1VSTzFSYWJ2cTd1c1JVRWZRVi9RZDkwQlFSOUJYOUFIRVBUdCsvWVhRUjhvMit6d3pYaGI5NUU5N1N1SnV5bmxzNTRNMXUwUHJDRVJOVkUveW5RdkdHc3RDdm9JK29LKzZ3NEkrZ2o2Z2o2QW9HL2Z0NzhJK2tDWkhnb2ZrK2p0SzVuWUtkSDE4TEZ3ZEFicjloUFdrSWlhcUZmaVcrcVY0Vjd3RFd0UjBFZlFGL1JkZDBEUVI5QVg5QUVFZmZ1Ky9VWFFCOG93Snh3ZmIrVys4cng5SlJNdmRpVDZXeVRpYXpzOVBKbkoybjNFV2hKUkUvWHhEUGVDQTZ4RlFSOUJYOUIzM2N2eVBoKzcyak54N1krMS9nUjlRVi9RRi9SZDl4YXo3N2Z2WG4rczlTZm9DL3FDdnFBUHBIb3ZDTU04c2RsWE1uTmlvc3VoZDN4dGt4cGY0eFlack4yRHJDVVJOVkdIWmJnWGZNWmFGUFFSOUFWOTExM1FGL1FSOUJIMEJYMEVmVUVmUWQrK2IzOFI5SUZtbWR1SW92MDhyZGxYTWpNL3JKN29XdGp1Nzc3T0gyUnlKdldtTlNXaUptaHNobnZCeDYxRlFSOUJYOUIzM1FWOVFSOUJIMEZmMEVmUUYvUVI5TzM3OWhkQkgyaUczNFVOUGFYWlZ6SjFXOEpyNGJLLyt6cmZDc3Rsc0g3UHRhWkUxQVRkbWVGZU1NUmFGUFFSOUFWOTExM1FGL1FSOUJIMEJYMEVmVUVmUWQrK2IzOFI5SUdlbUJkT2liZnNVcDdRZkY3TTJHNEpuKy9NZU1mWCtxVU0xdThHMXBTSW1xQ25NOXdMVnJFV0JYMEVmVUhmZFJmMEJYMEVmUVI5UVI5Qlg5QkgwTGZ2MjE4RWZhQzdKb1NOUFpuNXZKaTVsenNTL1RNUjhiWHQveTVmNzY4eVdjUDNXMXNpYW1JbSt5eG5MUXI2Z3I2Z0wrZ2o2QXY2Z3I2ZzcyRGZ3NmlnTCtnYlFWL1FGL1FGZlVGZjBJZTYvRlQrNmZFMlhkcFRtYytMRlhCYXd1dmdGNHY0bXRmTllBM3ZhMjJKcUltWm51RmUwTjlhRlBRUjlBVjkxMTNRRi9RUjlCSDBCWDBFZlVFZlFkKytiMzhSOUlHdWVDSnM2bW5NNThXS1dCRFdUSFFOZkxEeDliM2IxMzE2SmlGeXFqVW1vcWIwajlFeTNBNTZXNHVDUG9LK29PKzZDL3FDUG9JK2dyNmdqNkF2NkNQbzIvZnRMNEkrMEJuencxbEZwUE1rNXZOaWhkeVY4QnI0eGhMK1RFRGZETmJ4V2RhWWlPb245SHMwUzF1TGdqNkN2cUR2dWd2NmdqNkNQb0srb0krZ0wrZ2o2TnYzN1MrQ1ByQWtUNGZOUFlHSkZ4VTBJdUUxOFBnU3Z2WmRNbGpIYTF0akltcENKdnNzWnkwSytvSytvQy9vSStnTCtvSytvTzlnMzhPb29DL29HMEZmMEJmMEJYMUJYOUNIcXYwNjh1K0VaVDE5aVJjVk5DVXU5ZEtKdnY0YmQrTHJ2eW1UdGZ3TGEwMUVUZVVmcDJXNEY2eGlMUXI2Q1BxQ3Z1c3U2QXY2Q1BvSStvSStncjZnajZCdjM3ZS9DUHJBdTVrWXR2YlVKVjVVMkZrSnYvN2Y3Y1RYUDdlSWZSbXM1VDJzTlJFMUViL0ljQzhZWWkwSytnajZncjdyTHVnTCtnajZDUHFDUG9LK29JK2diOSszdndqNndEdC9Ldi9jTU1BVGwzaFJjZXNsK3ZMM2k2L3QxVTUrRDJNeVdNN0Y5L09LOVNhaUp1RDdHZTRGdzZ4RlFSOUJYOUIzM1FWOVFSOUJIMEZmMEVmUUYvUVI5TzM3OWhkQkgvaWI1OEwvOXFRbFh0VEF2UW0vOXJ0MDRmdDRJcFAxZklvMUo2SW00T3NaN2dYYlc0dUNQb0srb08rNkMvcUNQb0krZ3I2Z2o2QXY2Q1BvMi9mdEw4a0cvUnJlMjM5dURiWFUvbGFkRVM5cWE5K0VYL3ZydXZpOWJKN0JlbDRqekxmdVJOUTIyeXpEdldBL2ExSFFSOUFYOUYxM1FWL1FSOUJIMEJmMEVmUUZmUVI5Kzc3OVJkQlA1LzI2a3pYVVVnOWFkVWE4cUtWcFlabEVYL2RCWVhZWHY1K0xNMW5UUDdYMlJOUTJlak8rcGI0WjdnWEhXSXVDUG9LK29PKzZDL3FDUG9JK2dyNmdqNkF2NkNQbzIvZnRMNEorT3RNcnJ1RlQxbEZMZmNLeU0rSkY3WXhOK0hVZjFZM3ZaM3B4RHBUQm10N1oyaE5SMitpbVRQZUM3MWlMZ2o2Q3ZxRHZ1Z3Y2Z2o2Q1BvSytvSStnTCtnajZOdjM3UytDZmxydjJVT3RvNVlhWjlVWjhhSjJoaVg4dXQvZnplL3B3QXlXZFovNE9sOFE5TjJIMm1UWFRQZUNuMW1MZ2o2Q3ZxRHZ1Z3Y2Z2o2Q1BvSytvSStnTCtnajZOdjM3UytDZmxydjJRSGhkV3VwWldhRkZhMDhJMTdVeHZpRVgvTzFldkI5M1pmSnVqNWUwSGNmYW9OSkhSbit1djNHYXpESldoVDBFZlFGZmRkZDBCZjBFZlFSOUFWOUJIMUJIMEhmdm05L0VmVFRlOStlWVMyMTFGRnRlSTNQYmZ3ZGI1YnNzNEkrVFRReTRkZjh4QjUrYit0a3NLNEhoN21DdnZ0UTFmZjVIRDdIV1l1Q3ZxQXZMQXY2T05nWDlBVjlRZC9Cdm9kUlFWL1FONEsrb0Mvb0MvcUN2dW4rZXZwUW1HYzl0Y3pFdU95OVcvd2FmOFoxNzdRN0JIMmFKT1cvTmQ4cnZyWm5lL2o5L1djbWEvdDZRZDk5cUlXZWptOWxxVXozZ2Myc1JVRWZRVi9RZDkwRmZVRWZRUjlCWDlCSDBCZjBFZlR0Ky9aMVFUL2Q5KzQxMWxOTHRmcW53SXUvSmYyeTY5NHBDM0w0eVdPZkY3TndRY0t2OTFaTitQNG1kMlR3YThYajY5eE8wSGNmcXZEKzNzenJmNFMxS09najZBdjZycnVnTCtnajZDUG9DL29JK29JK2dyNTkzNzR1NktmNzN0M2NlbXFwVzl2d0dwL2p1bmZhV0VHZkp0Z280ZGY3b2laOWp6dG5zTHlMMzBZd1VkQjNIMnFCMHpMZkIyNndGZ1Y5QkgxQjMzVVg5QVY5QkgwRWZVRWZRVi9RUjlDMzc5dlhCZjIwMzcvL3o1cHFtZmxoalJhL3ZodTc3bDM2VmVuTEMvcFVjWCtLcjIyWjhFYVR2czhiTTFuZll3Ujk5NkdTM1I3ZlFwL005NEZYclVWQkgwRmYwSGZkQlgxQkgwRWZRVi9RUjlBWDlCSDA3ZnYyZFVFLzdmZnYzdFpVUzUzZWh0ZjRDZGU5MDBZTCt2VEF3UW0vMWlPYStIM09EU3Ruc0w3ZkgyWUwrdTVESmZsSjZKLzVIckN1dFNqb0krZ0wrcTY3b0Mvb0krZ2o2QXY2Q1BxQ1BvSStncjZnbi83MGkydjZvblhWTWxOYUhRRGkvKzg0MTczVG5vbEwxbHZRcHh0bWhvRUp2OVkvYmZMM2UxUW1hL3dLUWQ5OXFBUS9LSjZmS3JBSEhHRXRDdm9JK29LKzZ5N29DL29JK2dqNmdqNkN2cUNQb0krZ0wram44UjcrcG5YVlV2dTErUFZkd3pYdmtoMEZmYnBoWE1Ldjg4cGhYcE8vMzhjeldlTmJDZnJ1UTAzMGV0aWpRbnZBZmRhaW9JK2dMK2k3N29LK29JK2dqNkF2NkNQb0Mvb0krZ2o2Z240ZTcrRVZHejlkYW4yMXh2ZzJ2TWEvY3QwNzdRNUJuMjdZTE9IWCtXdDErNTdmOGYwL0p1aTdEL1hRL09LbjhzUGdDdDMvVjJsOFg5YWlvSStnTCtpNzdvSytvSStnajZBdjZDUG9DL29JK3ZaOSs3cWduOG43K0FKcnE2V0d0L2oxSGVXYWQ5cUNzRTZMWHByaVQxNHMxL2hiM3g4TWE0WDF3OFpoQlo4WHN6RWg4ZnY3YjByNnZpL0taSC83cXFBdm92WWc1RjhmTnFqZ2M5OVhyRVZCWDVRUjlBVjkxMTNRRi9RUjlCSDBCWDBFZlVFZlFSOUJYOURQNjMyOG5yWFY4cisvMjhyWGQxQ1k0N3AzMnFXTlg5VzlYZGk1K0JYTFlkOXdVQ01PamduSGgxUENtZUY3NGVKd2ViZ3UzQnJ1YXZ4bWhJZUw0QnNtaGtuaHRSbC9uZmxMK0h2c2czeGV6TWJvaE8vdDY1ZjRmVThQQXpKNVRwMHA2SXVvWFRBMWZDZDhwTUxQZlE5WWk0SytLQ1BvQy9xdXU2QXY2Q1BvSStnTCtnajZnajZDUG9LK29KL2ZlL2xuMWxmTHRDVFl2dVAxdmNsMXo4YkZQaTltNCszaXo1WWtmRjgvbytUdi80Qk05cmNmQ1BvaTZoSzhIcTRLdThTWHRWVEZuL2Myc0JZRmZVRmYwQmYwWFhkQlg5QkgwRWZRRi9SZFIwRmYwRWZRUjlBWDlQTjhMKzlnZmJYVTE1djQ4dldKLzE3L3hxOXZMMzRhZjZXd2FoZ1MxZ3pyaG0rNjV0blkwT2ZGYkZ5UjhHMjl1Qys4VlBMM2YyOG0rOXNuQkgwUjlSMWVEcmVFNDhLbXhmdWxSczk3NTFxTGdyNmdMK2dMK3E2N29DL29JK2dqNkF2NnJxT2dMK2dqNkNQb0MvcDVUcSs0dm85Yll5M3pTdU52OC80azNONzRGZTMvTjl3ZkhtejgzZXMvaENmREg4T2Z3dVF3SlV4ci9OcDJ2MGEvZWg3d2VURXIyeVQ4ZkxaOWk2N0IwRXllVng4UjlDc2ZVV2MzL2hSRThhZE5YbWpzbzNlR0s4Ti9OdjVzeXFlTGYvQlc0OC80eFhudW05YWlvQy9vQy9xQ3Z1c3U2QXY2Q1BvSStvSys2eWpvQy9vSStnajZnbjYrNytkUjFoaTAxZDQrTDJianFlSWZRaVY4UDcrOFJkZmh0RXoydDRNRWZlTTViOGJSMXFJOVVkQVg5QVY5MTEzUUYvUVI5QkgwQlgzWFhkQVg5QkgwRWZRRi9iemZ6OHMxL282c3RRWnQrSzBOSFMzODI4MnVkNCtOU2Z4ZVBxTkYxMkZ5L0YvMnplUWM2MDFCMzlUNEdXOUFlTlZhdENjSytvSytvTys2Qy9xQ1BvSStncjZnNzdvTCtvSStnajZDdnFEZjlTbit6dkd5WVlXd1N1UHZucThkTm1qODNkOHRHNzhpZHNmd2Y4SmU0WURHVDlPUGJ2eTAxUW5obEhCbUdCc3VDcGVHcThQTjRZNXdkL0hydkJ1L2d2YXhNREZNYXZ3SzkrbCtmVHUwM2NuaVJUYUsrK1hLQ1QrYkhkRGk2N0ZUSnMrczV3cjZwc2FmNzhkWWkvWkVRVi9RRi9SZGQwRmYwRWZRUjlBWDlGMTNRVi9RUjlCSDBNOHA2UGRwL0tUU29QQ0JzRVpZSnd4clJQU3R3clpGcEFoZktINE5kaml3RWRHL0ZvNXBSUFJUdzFuaGU0MklmbG00cGhIUmY5YjRtK2kvTHI3dXh0K24vMk1qb2hkLzMvV3RNTmRyQ29SNTRZUGlSVGF1U2Z6WjdCY3R2aDQzWlBMTXVvR2diMnI2Mlg1Z3EzODZYOUFYOUFWOVlWblFSOUFYOUFWOVFkL0J2b2RSUVYvUU40SytvQy9vQy9xQ2ZrK3U1UTljUnlBeDE0c1hXZGt1NGVleUQ0VUZMYjRlYzFQK2pRWHZ1RDczQy9xbWhwL3QvOXRhdENjSytvSytvTys2Qy9xQ1BvSStncjZnNzdvTCtvSStncjdYVnREUEtlaVBjeDJCeEh4S3ZNakdzM0g1ZWlmOFhQYk5ObDJYSXpONWJ0MUgwRGMxKzF5L1FlTzN3RmlMOWtSQlg5QVg5RjEzUVYvUVI5QkgwQmYwWFhkQlg5QkgwRWZRRi9RQnV1Rng4U0lyeHliK1hQWkVtNjdMWTVrOHQvWnYvTmtiUWQvVTVYUDlQZGFpUFZIUUYvUUZmZGRkMEJmMEVmUVI5QVY5MTEzUUYvUVI5QVY5UVYvUUIraStROFdMYkJRLzVicHF3czlrbjJqejlkazBrMmZYTXdWOVU1UFA5SWRZaS9aRVFWL1FGL1JkZDBGZjBFZlE5MkZlMEJmMFhYZEJYOUJIMEJmMEJYMUJINkQ3cG9mbHhZdHMzSlQ0TTluWU5sK2ZDek41ZGwxYjBEYzErRHkvYnBocExkb1RCWDFCWDlCMzNRVjlRUjlCMzRkNVFWL1FkOTBGZlVFZlFWL1FGL1FGZllEdU8xZTh5TXBPQ1QrUzlZdXZiMHFicjgrYllVQW16NjkzQ2ZxbXdyTlVySVZIckVWN29xQXY2QXY2cnJ1Z0wrZ2o2QXY2Z3I2Zzc3b0wrb0krZ3I2Z0wrZ0wrZ0E5ODFIeEloc3Z4bVhyay9EejJPY1R1VTc3WmZMOHVydWdieXI4V2Y0Y2E5R2VLT2dMK29LKzZ5N29DL3JXb0tBdjZBdjZncjdyTHVnTCtnajZncjZnTCtnRDlNd3Z4WXVzbkpqNDg5ajFpVnluZXpKNWhDMStvOEhMZ3I2cDRHZXpBNjFGZTZLZ0wrZ0wrcTY3b0Mvb0MvcUN2cUF2NkF2NnJydWdMK2dqNkF2NmdyNmdEOUJ6WHhBdnNqRS9ySjd3czlpZ01EdWg2N1ZXSnMrd0p3djZwbUtmeTdaTTZWNGc2QXY2Z3I2d0xPampZRi9RRi9RRmZRZjdIa1lGZlVIZkNQcUN2cUF2NkF2NmdqNlFxMGx4TytvclhtVGp0c1NmeFVZbGRyMU96ZVFaZGtqakgyc0krcVlLbjhrK0V2NXNMZG9UQlgxQlg5QjMzUVY5SStnTCtvSytvQy9vdSs2Q3ZxQ1BvQy9vQy9xQ1BrRFBIUzllWkdXM3hKL0ZIa2pzZXIwVVgxYWZUSjVqYnhYMFRRVStqMzBvUEc4dDJoTUZmVUZmMEhmZEJYMGo2QXY2Z3I2Z0wraTc3b0srb0krZ0wrZ0wrb0krUU0vTkNhdUlGOWw0T1M1WHY0U2Z3NFltZXQxMnpPUTU5bk9DdnNuOHM5amc4SXkxYUU4VTlBVjlRZDkxRi9TTm9DL29DL3FDdnFEdnVndjZnajZDdnFBdjZBdjZBTTF4cFhpUmxkTVNmdzc3ajBTdjIvV1pQTXIyaWEvMVQ0Syt5ZlJ6MktyaGNXdlJuaWpvQy9vSStvSytFZlFGZlVGZjBCZjBYWGRCWDlCSDBCZjBCWDFCSDZCNXRoQXZzckVnckpud1kxaXYrUHFlUy9nM1VheVV5YlBzY1lLK3lmQXoySHFwLzJNVVFWL1FGL1NGWlVFZkIvdUN2cUF2NkR2WTl6QXE2QXY2UnRBWDlBVjlRVi9RRi9TQjJ0M0Q3Q3N0ZFZmaXoyQmJKMzc5anNqa1diYjRsZVZ6QlgyVDBlZXZMY05VYTlHZUtPZ0wrZ2o2Z3I0UjlBVjlRVi9RRi9SZGQwSGZJWUdnTCtnTCtvSytvQS9RWFA4bVhtUmxST0xQWUJjbmZ2MG1aUFE4ZTUyZ2J6SlpxL3VGV2RhaVBWSFFGL1FSOUFWOUkrZ0wrb0srb0Mvb3UrNkN2aEgwQlgxQlg5QVg5QUdhNi9Xd3JIaVJqU2x4bVpaTytQbHJtZkJHQnRkeGsweWVaN2NWOUUzaXMzUzh2dWRiaS9aRVFWL1FSOUFYOUkyZ0wrZ0wrb0srb08rNkMvcEcwQmYwQlgxQlg5QUhLTWZaNGtWV3prcjgrZXRmTTdtT0YyVHlTTnNydnRabkJIMlQ2UHY5dytGaGE5R2VLT2dMK2dqNmdyNFI5QVY5UVYvUVI5QVg5STJnTCtnTCtvSytvQTlRamdWaExmRWlLK3Y1UkZDN3p6OUhDZm9td1g5b01pcE10eGJ0aVlLK29JK2dMK2diUVYvUUYvUUZmUVI5UWQ4SStvSytvQy9vQy9vQTVibGR2TWpLdlQ0TjFQTHp6L3ZDYkVIZkpMSWVpNS9LLzZXMWFFOFU5QVY5QkgxQjN3ajZncjZnTCtnajZBdjZSdEFYOUFWOVFWL1FCeWpmNThTTHJPenIwMEJ0UHdOZEx1aWJOcS9CL3VFYk0vNDYxcUk5VWRBWDlCSDBCWDBqNkF2NmdyNmdqNkF2NkJ0Qlg5QVg5QVY5UVIrZ1pNL0dyYWUzZUpHTmFXRVpud1pxK3hsb1N4SFZ0SEg5N1ZIc0daVUp4NEsrb0Mvb0M4dUN2cUJ2ZXhmMEJYMUIzOEcraDFGQlg5QTNncjZnTCtnTCtvSytvQTlrWUl4NGtaV3hQZ25VL25QUUJCSFZ0SGpOYlJOK1ZibHdMT2dMK29LK3NDem9DL3EyZVVGZjBCZjBIZXg3R0JYMEJYMGo2QXY2Z3I2Z0wrZ0wra0RpWm9VVnhZdXNEUE5Kb1BhZmd3NFRVVTJMMXRyMjRiN0tobU5CWDlBWDlJVmxRVi9RdDkwTCtvSytvTzlnMzhPb29DL29HMEZmMEJmMEJYMUJYOUFIRWpkT3ZNaktlSjhDVE9QWmRvYUlha3FhcGVKMUdoRWVySHc0RnZRRmZVRmZXQmIwQlgzN3ZxQXY2QXY2RHZZOWpBcjZncjRSOUFWOVFWL1FGL1FGZlNCeEc0c1hXUm5wVTRCcHZEOHVGbEZOazlmVWtIQktlS1UyNFZqUUYvUUZmV0ZaMEJmMFBRSUkrb0srb085ZzM4T29vQy9vRzBGZjBCZjBCWDFCWDlBSC9MUzNmYVZKcGhkbkhUNEZtTWI3WTJNUjFUUmhIUTBNKzRYYncveTYzVmNGZlVGZjBCZVdCWDBjN0F2NmdyNmc3MkRmdzZpZ0wrZ2JRVi9RRi9RRmZVRmYwQWRTdHE5NGtaVUxmQUl3NzNpUFBDeWltbTZzbXhYQ1h1SEdNTHZPOTFWQlg5QVg5SVZsUVI4SCs0SytvQy9vTzlqM01Dcm9DL3BHMEJmMEJYMUJYOUFYOUlGVXZScTNtNlhGaTZ4czVCT0FlY2Q3NU45RVZOT0o2UlBYZmROd1FyZy96SE0vRmZRRmZVRmZXQmIwRWZRRmZVRmYwSGV3NzJGVTBCZjBqYUF2NkF2NmdyNmdMK2dEYVR0VnZLalgzbUlxK1hsb1FIaERSRFh2V0JjcmhoM0N0OE1kWVpwN3FLQXY2QXY2Z3I2Z2o2QXY2QXY2Z3I2RGZRK2pncjZnYndSOVFWL1F0Ky9iWHdSOUlCL0YzMGxlWGJ6SXlzR2UvczBpM2lmZkUxRnIrOW92Vi96bWp1TFBwNFRUd3MxaG92dWxvQy9vQy9xQ3ZxQ1BvQy9vQy9xQ3ZvTjlENk9DUG9LK29DL29DL3IyZmZ1TG9BL2s3U2J4SWlzencwQlAvMllSNzVQMVJkUnNwMWZvRjlkazJjYm5sZmVIVmNQUXNFbHhCaFQrTll3S3g0WHp3NjNoZCtGMTkwWkJYOUJIMEJmMEVmUUZmUVI5Qi9zZVJnVjlCSDFCWDlBWDlPMzc5aGRCSDZpbTdjU0xySXp6NUcrVzhGNzVsWWpxUG9TMUtPZ2o2QXY2Q1BxQ1BvSytnMzBQbzRJK2dyNmdMK2dMK3ZaOSs0dWdEK1R2eVk2Ly9sU29lSkdQelR6NW15VzhWL1lSVWQySHNCWUZmUVI5UVI5Qlg5QkgwSGV3NzJGVTBFZlFGL1FGZlVIZnZtOS9FZlNCL0IwdVhtUmxncWQrMDRuM1N2L3dtb2pxUG9TMUtPZ2o2QXY2Q1BxQ3ZxQXY2RHZZOXpBcTZDUG9DL3FDdnFCdjM3ZS9DUHBBdnQ3SzZXK3hlNzMrWXJTbmZ0UEo5OHVaSXFyN0VOYWlvSStnTCtnajZBdjZncjZnNzJEZnc2aWdqNkF2NkF2NmdyNTkzLzRpNkFQNU9sKzh5TXJiWVVWUC9hYVQ3NWVoSXFyN0VOYWlvSStnTCtnajZBdjZncjZnNzJEZnc2aWdqNkF2NkF2NmdyNTkzLzRpNkFQNTJrQzh5TW9WbnZoTkY5OHpkNG1vN2tOWWk0SytvQy9vQy9vSStvSytvQy9vTzlqM01Dcm9JK2dMK29LK29HL2Z0NzhJK2tCKzdzbHcvNjc3YTdhTkozN1R4ZmZNN2lLcSt4RFdvcUF2NkF2NmdqNkN2cUF2NkF2NkR2WTlqQXI2Q1BxQ3ZxQXY2TnYzN1MrQ1BwQ2ZQUVg5ckR3Vmw2Q1hKMzdUeGVrWGErZGxFZFY5Q0d0UjBCZjBCWDFCSDBGZjBCZjBCWDBIK3g1R0JYMEVmVUZmMEJmMDdmdjJGMEVmeU1kTFJlZ1Q5TE15eHRPKzZlYjc1bVFSMVgwSWExSFFGL1FGZlVFZlFWL1FGL1FGZlFmN0hrWUZmUVI5UVYvUUYvVHQrL1lYUVIvSXg3Y3kzYi9yK25yTkNTdDcyamZkZk44TUNmTkZWUGNockVWQlg5QVg5QVY5QkgxQlg5QVg5QjNzZXhnVjlCSDBCWDFCWDlDMzc5dGZCSDBnZlhQRFlFSGZzNWlwMWVla1cwVlU5eUdzUlVGZjBCZjBCWDBFZlVGZjBCZjBIZXg3R0JYMEVmUUZmWWZJZ3I1OTMvNGk2QVBwdXpyai9idXVyOWwybnZSTkQ5ODdueE5SM1lld0ZnVjlRVi9RRi9RUjlBVjlRVi9RZDdEdllWVFFSOUFYOUFWOVFkKytiMzhSOUlIMGJTWG9aK1haK05aN2U5STNQWncrc1piK0pLSzZEMkV0Q3ZxQ3ZxQXY2Q1BvQy9xQ3ZxRHZZTi9EcUtDUG9DL29DL3FDdm4zZi9pTG9BK242ZmViN2R4MWZzMk05NVpzbXZYK09FMUhkaDdBV0JYMUJYOUFYOUJIMEJYMUJYOUIzc085aFZOQkgwQmYwQlgxQjM3NXZmeEgwZ1hSOVJkRFB5cnl3cXFkODA2VDN6d2ZDWEJIVmZRaHJVZEFYOUFWOVFSOUJYOUFYOUFWOUIvc2VSZ1Y5QkgxQlg5QVg5TzM3OWhkQkgwalBHOFhuWWtFL0t6ZDV3amROZmc5ZEs2SzZEMkV0Q3ZxQ3ZxQXY2Q1BvQy9xQ3ZxRHZZTi9EcUtDUG9DL29DL3FDdm4zZi9pTG9BK2s1dXdMN2Q5MWVzNTA4NFpzbXY0YytMYUs2RDJFdEN2cUN2cUF2NkNQb0MvcUN2cUR2WU4vRHFLQ1BvQy9vQy9xQ3ZuM2YvaUxvQTkwM0owd05md3FQaHdmREw4TlB3cFhob25CT09Da2NFdzRMQjRUZHd3NWhxN0JoR0JvR2grWGpOdEtuSXZ0M25kYkJpMVY1M1V4UzB5dlcxdE1pcXZzUTFxS2dMK2dMK29JK2dyNmdMK2dMK2c3MlBZd0srb0srRWZRRmZVSGZ2bTkvRWZTaERuL2Z2UGcxOXBQQ1UrR1JjRS80YWJnNi9EQjhONXdhL2oyTURpUERpT0lucjhNbnc4WmgzZkRCc0VLODNmc2xIQUdIaEIyYjlSbkV2ckpFSjNxNk55VzlqNDRVVWQySHNCWUZmVUZmMEJmMEVmUUZmVUZmMEhldzcyRlUwQmYwamFBdjZBdjY5bjM3aTZBUHFWZ1EzZ292aDRuaDBmQ3JjRWU0TGx3U3pnMm5oK1BEMThPWHc5NWhsL0Nwc0duNFdDTnF2eThzVTlISHFkN3h2WDI0OFE4T2pnNC9DZzgxcnQvZnJ1ZG84YUowODhQcW51NU5TZStqNGg3MnRvanFQb1MxS09nTCtvSytvSStnTCtnTCtvSytnMzBQbzRLK29HOEVmVUZmMEJmMFhVOUJIN3BxVm5nMVBCZitFSDRkZmg1dURKZUg4OE9aNGR0aFREZzQ3QnQyQzl1RnpjT3c4Skd3Y3ZFNU1ONUN2VHdsdld1NEw2N1J6bzFmMjM5cGVEak03TVJydEpaNFVicmJMRkZUOG52cE1oSFZmUWhyVWRBWDlBVjlRUjlCWDlBWDlBVjlCL3NlUmdWOVFkOEkrb0srb0Mvb3U1NkNQblRXczdIVSszcWFhZnIwS1FKODR6Y05mTE1SOFg3VHlYRC9icDRTTDFwaU4wdlhsUHhlMmtKRWRSL0NXaFQwQlgxQlg5QkgwQmYwQlgxQjM4RytoMUZCWDlBM2dyNmdMK2dMK3E2bm9BOWQ4VWxQTXowSzkwUERydUhmd3hYRnZhZnhHdythK1JxZExWNlU3dVg0VnZ0bHNONG11MmY5azhNemV4NytnNGpxUG9TMUtPZ0wrb0srb0krZ0wrZ0wrb0srZzMwUG80SytvRzhFZlVGZjBCZjBFZlNoczY3d05MUEU2UnZYYVozR254ZzRMbHdaSG0zaDM4UCt0SGhSdXRNeWVJN2EzdjJxblAyK3hhL2pvU0txK3hEV29xQXY2QXY2Z2o2Q3ZxQXY2QXY2RHZZOWpBcjZncjRSOUFWOVFWL1FSOUNIemlxaTlDQlBOUDhUN3RjTlh3akhoeCtIMzRmWmJYeDlwc2ZYdFpSNFVhb0ZZYzBNbnFNdWM3OWFwSTluOUR3OGNNWmZSMFIxSDhKYUZQUUZmV0ZaMEVmUUYvUUZmVUhmd2I2SFVVRmYwRGVDdnFBdjZBdjZncjZnMzFaRkJIMHRQQjhtaFBIaHJuQlR1RHljSDg0TTN3NUhoVkZobjhhdkw5ODIvRXRZUDF6aldwYnVxelY3Zk9rWDMvTkh3KzdoVytIcXhxL0JucFBnYTNPRGVGRzZ1ekk1VzVuaFhyVkk1MlQyVEh5UmlPbytoTFVvNkF2NmdyNmdqNkF2NkF2NmdyNkRmUStqZ3I2Z2J3UjlRVi9RRi9RRmZVRy9LeitkK2xieE42VERNNDIvQVg1ZnVMMjRGeld1dzlqaVYxSTM3dm1qdzhnd0l1d1V0Z2tiTlg0bCtRZkRDbkg1K2paeFRXOXFQWmZ1OXhWOVRGa3F2cmVQaFQwYi8zQ2srTWNoajRXNUdiMDJJOFdMMG8zSTRCbHFYL2VweFhxMStJYzZHVDBUYnlTaXVnOWhMUXI2Z3I2Z0wrZ2o2QXY2Z3I2ZzcyRGZ3NmlnTCtnYlFWL1FGL1FGZlVHL21rRy9DSkhUd292aGlmQlF1RHZjRXE1cS9OVGZPZUdrY0V6amIvWHUzL2dWNHA4Sld4Uy9tcmo0OWRKaGxlSjVQYjdWWGhuY1B4NjBwa3UzU2NaYnpOTHg5Vy9RK0VjbUo0YnJ3dU9aaGZ0RkdTeGVsR3BLc1g0eXVBZmU2UjYxUkx0bTlsejhrSWpxUG9TMUtPZ0wrc0t5b0krZ0wrZ0wrb0srZzMwUG80SytvRzhFZlVGZjBCZjBCZjMyQnYxWnhVOE5obWNiZjRmN2dVYVV1U0ZjR3M0TFp6Uis1ZmVSNFN2aGk4VjZDSjl1L0dSNjhkUEZRNHA5THZTdjhWN2pwMVBMZDJFRzY2Qi9HQmIyYXZ5amxldkRrMkZlUlYrVFI4U0wwcDJWd2JvZkhPYTdSeTNSelpudGF5TkZWUGNockVWQlg5QVhsZ1Y5QkgxQlg5QVg5QjNzZXhnVjlBVjlJK2dMK29LK29DL285K3hham03OGl1NGZodStHVThPL2g4UERseHEveG52SHNIVVlIdFlPcTRhQjhUL3ZZNGRvNmhRL2dmMW42N3BVMHh1L3NTR0YvV0taOEwvQzN1SGtjR040cW9aUjh6L0VpOUt0bDhIejAxSHVUNTMrRFRZclovUmNQQ0M4SWFLNkQyRXRDdnFDdnJBczZDUG9DL3FDdnFEdllOL0RxS0F2NkJ0Qlg5QVg5QVY5UWQ5VTVSNXlrblZkcmIvWEh2OS95NFlORzcrWm92Z0hNemVGWi93MDh2L1lWTHdvMWIyWjNQdCs1NzNRYVVka3RxK05GVkU5MzJJdEN2cUN2ckFzNkNQb0MvcUN2cUR2WU4vRHFLQXY2QnRCWDlBWDlBVjlRZDlVNVI2eWFrWCtKbnJLeHBjWTdvYzMvblRDYWVFbllXSlk0Sm92MHF0eDZYcUxGNlhhTjRQNzNqRHZoUzc1ZldiNzJ2b2lxdWRickVWQlg5QVhsZ1Y5QkgxQlg5QVg5QjNzZXhnVjlBVjlJK2dMK29LK29DL29teXJkUjY2MnRrdTNmZzgvLzIwYzlndW5oMXZDczhKOXQxd2lYcFJxV3ZHbkhUSzQ1LzJYOTBLWERjOXNYN3RQUlBWOEsraGJpNEsrb0M4c0MvcUN2aEgwQlgxQjM4RytoMUZCWDlBM2dyNmdMK2dMK29LK3FjcDlaRXRydTNULzNZblhZYm53aVhCQU9DUDhORHduM0RmVm51SkZxY1ptY012ckUxL25TOTRMbFh4dC8vNzk5VVVSMWZPdG9HOHRDdnFDdnJBczZBdjZSdEFYOUFWOUIvc2VSZ1Y5UWQ4SStvSytvQy9vQy9xbVN2ZVMzMXJmcFpvYStqZXU5ZkxGMzNFUEI0WXp3MjNoVDY1UjZZby9MZkZlOGFKVXd6SzQxMjNudmRBdHI4WGxXenFqUGExL21DS2llcjRWOUsxRlFWL1FGNVlGZlVIZkNQcUN2cUF2NkhzWUZmUUZmU1BvQy9xQ3ZxQXY2SnVxM0V0R1d0K2xleWk4NERxMHpUM2lSYW5HWjNLdnU5UjdvZHQyejJ4Zit5OFIxZk90b0c4dEN2cUN2ckFzNkF2NlJ0QVg5QVY5UWQvRHFLQXY2QnRCWDlBWDlBVjlRZDlVNVY2eVRQRVRtTlk0RlhhMGVGR3FrUm5jNXdhRXQ3d1h1dTNXelBhMXRkcnhKMHRFVkFSOWExSFFGL1FGZmRkZDBCZjBCWDFCWDlBWDlBVjkxMTNRRi9RUjlBVjlRVi9RTjJYZFQwNjN4cW13ajRrWHBabGVuRk5rY0kvYngvdWdSK2FGRDJTMnIvMWNSUFY4SytoYmk0SytvQzhzQy9xQ3ZoSDBCWDFCWDlEM01Dcm9DL3BHMEJmMEJYMUJYOUEzVmJtZkRBbnpyWE1xNkhueG9sUVhaSEtQKzVuM1FvK055V3hmKzRLSTZ2bFcwTGNXQlgxQlgxZ1c5QVY5SStnTCtvSytvTzloVk5BWDlJMmdMK2dMK29LK29HK3FkRSs1MFRxbmdzNFZMMHExVVFiM3RzSCt3VkpUUEpiWnR0WXZ2dWJKSXFyblcwSGZXaFQwQlgxaFdkQVg5STJnTCtnTCtvSytEMGFDdnFCdkJIMUJYOUFYOUFWOVU1Vjd5cWVzY3lwb1IvR2kzdnRDZkoxSGVoODB6U2FaN1dzbmlhaWVid1Y5YTFIUUYvU0ZaVUZmMERlQ3ZxQXY2QXY2UGhnSitvSytFZlFGZlVGZjBCZjBUWlh1S3hPc2RTcGtWbGhHdkNqTndabmMxeDcxWG1pYTh6TGIwMVp2NVc5bkVGRVI5SzFGUVYvUUYvUmRkMEZmMEJmMEJYMUJYOUFYOUYxM1FWL1FSOUFYOUFWOVFkK1VmVjhaWmExVEliZUtGNldaR1FabWNFL2J3UHVncVY0UC9UUGIxMjRSVVQzZkN2cldvcUF2NkF2TGdyNmdid1I5UVYvUUYvUjlNQkwwQlgwajZBdjZncjZnTCtpYnF0eFhCb1JwMWp0K2d0em54U1VZbDhrOTdRenZnNllia2RtK3RwT0k2dmxXMExjV0JYMUJYMWdXOUFWOUkrZ0wrb0srb08rRGthQXY2QnRCWDlBWDlBVjlRZDlVNmQ1eXR2Vk9SUXdSTDBxeldRYTNzOTd4ZFU3eVBtaTYyelBiMW9wMThMeUk2dmxXMExjV0JYMUJYMWdXOUFWOUkrZ0wrb0srb08rRGthQXY2QnRCWDlBWDlBVjlRZDlVNWQ2eVpsaGd6Wk81UDRnWHBabVF5YjFzVysrRFVoUi9rMzQxbjY5RVZBUjlhMUhRRi9RUjlBVjlJK2dMK29LK29DL291KzZDdnFDUG9DL29DL3FDdm1uZi9lVldhNTdNblM1ZWxHWjBKdmV4Uzd3UFN2T056UGEwRDRTNUlxcm5XMEhmV2hUMEJYMWhXZEFYOUkyZ0wrZ0wrb0srRDBhQ3ZxQnZCSDFCWDlBWDlBVjlVNVg3eXc3V1BKbmJXcndveGR0aHhRenVZUVBDZE8rRDBqeVo0YjUycllqcStWYlF0eFlGZlVGZldCYjBCWDBqNkF2NmdyNmc3NE9Sb0Mvb0cwRmYwQmYwQlgxQjMxUmxlc1ZyL3RUL2IrOU9vQ1lweTN1QmZ6TU13NmJNWVF2N0lnaktCVUV5cUZGWjFFQndGd1ExaDRDQjZMMG94R2pRb0t3YXVlTGxvbGRCOEhJRFFrQUdtQ0JoZFdNNUVoU0NDamhCUkZiWjk4d24yOHl3RERONVN0cHo1bkptNmVxdnErdDkzL3I5ei9tZG5HT1kvcnJxcWE3cXFuOTNsKzJlVEQwUjIvQVU1VVVqenM3a1BkSStYZ2VOZTB0bTc1dDNVYUo2ZjZ2UXR5MHE5Qlg2aW1XRnZrSmZGUG9LZllXK1F0K0prVUpmb1M4S2ZZVytRbCtocjlDWEhETTU1cnRaZUgvMU04cmh1K0hHM2pkeGJmdmthS2J5b2pGdnkrUTkwbys5RGhwM1NvWWZWTHREaWVyOXJVTGZ0cWpRVitncmxoWDZDbjFSNkN2MEZmb0tmU2RHQ24yRnZpajBGZm9LZllXK1FsOVNMdTVmdlVoeGYxYXZ1SjlyKzZZd0gxVmVOT0wycWhUTjRQMVJkYi8wK1Y0SGpYc3lySnpaZStmUEtWRzl2MVhvMnhZVitncDl4YkpDWDZFdkNuMkZ2a0pmb2UvRVNLR3YwQmVGdmtKZm9hL1FWK2hMS3NYOUJ4WXA3bjhWNXRtTzZZQVh3MXJLaTBZY2tzbjdvODk2SFl6TVgyWDIzbm5OSm45OVJvbUtRdCsycU5CdnpyNVZRVGtpMXJkQ1g2RXZDbjJGdmtLL1hmdjJUdDVHd2ZwVzZDdjBSYUd2MEZmb3QrdjM0WkVoc1Q0Vitqa1U5NGNwN3VFUHJsTmVOT0w1c0hZbTc0OW1lUjJNekJVWnZuOCtTNG5xK29sQzM3YW8wQWVGdmtKZkZQb0tmWVUrS1BRVitxTFFWK2dyOUZIb3l6Q3pYS3ovelJjcDdtY283bUdKamxSZWRQZDlWRHpQcmIwR1JtcEIyQ2l6OTg4N0tGRmRQMUhvMnhZVitxRFFWK2lMUWwraHI5QUhoYjVDWHhUNkxrUXI5RkhveTBTSys5MFY5ekN3UDFWZU5PSXZNbmx2OUwrOUJueUlwby90NUdZbHFtMVhvVzliVk9pRFFoOVE2Q3YwUWFFUEtQUVYraWowcFovaS92QmVjVDlMY1E4VDlsQzh2aVlwTDRidTduamFrelBZdDFhM0lYbkE2MkRrN3NyaGRmZXkxK0RmS2xGdHV3cDkyNkpDSHhUNmdFSmZvUThLZlVDaHI5QkhvUzlWY2IvRklzWDkyYjNpL2xuYkV6VGlWT1ZGSTQ3SVpMM3U0alhRbXAweWV3ODliYzVMVWFLaTBMY3RLdlJCb1E4bzlCWDZvTkFIRlBvS2ZSVDZIU3J1OTFEY1E2cytxTHdZdXZsaC9Velc2eGxlQTYwNUxjUDMwYWNxVVZIbzJ4WVYrcURRQnhUNkNuMVE2QU1LZllVK0N2MXlpL3NqZXNYOWZ5anVJUW5QaDFjcUw0YnU0a3pXNmNyaGFhK0QxbFRyZnBYTTNrZHYzOEI2K0dKR2JMY0tmY2RFaFQ0bzlBR0Z2a0lmRlBxQVFsK2hqMEkvNitMK05ZcDd5TW9WeWdzQVFLRVBDbjFBb2EvUUI0VStvTkJYNktQUUw2KzQvMkN2dUQ5SGNRL1orbnVGUGdDZzBBZUZQcURRVitpRFFoOVE2Q3YwVWVqblhkd2YyU3Z1YjFMY1ExRzJVT2dEQUFwOVVPZ0RDbjJGUGlqMEFZVytRcCt1T2ltRGw4V1VlSjZ2WFV4eC81ejVRZEh1Y0w5Z0FFQ2hEd3A5UUtHdjBBZUZQcURRVitqVFZWZkZKcmQ4Z3NYOW5yM2kvbHpGUFhUV005VitRS0VQQUNqMFlmUjJWZWdESXpCVG9ROUoyTldGTVdBRVppcjBZYkJ2dm9iVkV5cnVmNjI0aDg2Nkoxd1VqZzU3aGMxalB6RXB3K08zV1FLQVFoK3lkOXJDOGVtVEZmcEF3KzRPbXlyMG9YV254YVk5MllVeG9HRjNoMDBWK2xEYjc4TnJSbFRjYjlrcjdvOVMzRVBuelEyL0NLZUdUNFdkd3JTQ2p0OW1EQUFLZmNqYUtRdkhwdy90azdYV0o3QUV0NGNOTXozeFYraFRrbE9HK1kwYTZ4TllndHZEaG1NRlJxRlB3MTRJdXpSYzNNOVUzRVBuM1I4dURjZUVqMVMveWpHc0Qvd3E5QUVBaFQ0TTM4bkRMUE1WK3NBUy9DYXNrL0dKdjBLZlVwdzg3Si9IdEU2QnhmaE5XS2ZnUWtDaFQ1TStNY0h0YytQZVQyTC9zYmkvT1R4dnZVSm5QUnR1Q0tlSHo0UzN6Mm52ZGg0Sy9mWlV4NEx2aG44STd3eGJoNDE2djhDd1hQemZsY0lhWVl1d2F6aWcraUI0NzhOZkN4cDRQbCtzNmVtRzFrc3F6OE84OHA1WGlqTWIxTHl3V28zOTZvWDJoV2FsMElmUk9ISFlaYjVDSDFpTVg0VTFNei94VitoVGdoT2J1TmVsOVFxOHpLL0Ntb1VYQWdwOW12TE5JV3lmWjFtUDBGa1BoUitHWThQZVlhdnFGenJHcEl2bkxWWHg5Rys5RDNGc01zSDF0c0djbDI3QjhNdWhsU3YxbjhQRGpaUThpVHdQODhwdVhzblBiQUsrVy9PNTcyWmZhRllLZldqZU41dDZnMnpkQW92NGVWaXRnQk4vaFQ2ZEx3aGNHQVA2OFBNNjN4SlE2TVAvNXdmVk40TVUra0FmcXR0bHpBcG5ocytHWGNKYUtudm5MYjFmWkRtajkyR09KdGJoVzhJbENtTHo2bkNobjhYTUptREhtazk1VXZ5YnUrd0x6VXFoRDgzNWVwTnZrSzFmb09lbjRaV0ZuUGdyOU1uWjExMFlBMGJncDZHSTQ3NUNuNVorL25QVklXMmZDbjBveTZQaHN2QzFzRy9ZSmw3cXk2dm5uYmNzeGpsaHd4R3R5NTE3eHk0RnNYbDFxZERQWm1ZRHVuWEE1L3A1KzhLUkwyTXBzMUxvd3pJYzIvU096RG9Hd2hWaDVZSk8vQlg2NU9yWUVidytyR2ZnaWxETWNWK2h6NGc5TnRHZkFGWG9ReEZlbVBQU1BYcG5oRU42UDQyN2pocmVlVXNmN2czdmJtR1ZyaEIvOXhzS1l2UHFRS0dmM2N3R2RQQ0ErOWExZXI4Y1kxOW9WZ3A5R0tLdmpHSVBaajFENTMwL3JGallpYjlDbnh4OVpVU3ZEK3NhdXUzN29hamp2a0tmRVhvMnZIWEkyNmRDSDlMM24rSEtYZ0d3WDlpdUtnUlU3czViQmxEOTVQTXJXbDZ2ZjlQN2VXc0ZzWG1WV09obk9iTUJiK1d5NWdTZTQ5bjJoU09aVXdtelV1aERINzQ4cXAyWGRRMmRkdjdDOGVsVEN6enhWK2lUbXkrUDhQVmhmVU4zblIrN2dlS08rd3A5Um1pZkJyWlBoVDZrWTM2NEpad2JEcTIrT1JqV1Y2MHI5SWZrK0Zpc3lZbXMyNzNDaXdwaTh5cXMwTTkyWmdNNGQ0TFBieWY3d3BITUtmZFpLZlNoRDBlTmNzZGxmVU5uelZnNFBuMUtvU2YrQ24xeWN0U0lYeC9XT1hUVGpOZ0ZGSG5jVitnekl2K3pvZTFUb1EvdEdBOVhoUlBDeDhMMlhmc0ZHNFgrU0IyZTRQbzlTRUZzWGdVVitsblBiQUR2R01Meis0MTlZZU56eW5sV0NuM293MkdqM21sWjU5QkozMWs0UG4zeVdLRlI2Sk9SdzFwNGZWanYwRDNmU2VWYkVBcDlNblZlYkVxVEZQcVFwZXFiZDdkVnIrTndSSGhmMkVoZHJ0QWZvVzhudkk1bktvak5xNEJDUC91WjFYVG5NTjZYeHVOOHlyNncwVG5sUEN1RlB2VGhrRFoyV05ZN2RNNUpDOGVuVHhvck9BcDlNbkZJUzY4UDZ4NjY1YVNtaWtpRlBoMXhmVmk1d2UxVG9RL2s2R3puTFgyNUpCWmx1WVRmSTYwVm5sQVFtMWZHaFg0Uk02dnA4ME42YnRQbXZCVDd3bWJtbE91c0ZQclFoNFBiMm1GWjk5QXB4M1hrd3IxQ245UWQzT0xydy9xSDd1akVjVitoVDRNZUNPczF2SDBxOUlFYzdlQzhaWm1xY25LMURONG5IYW9nTnE5TUMvMWlabGJEQzJIdElUNjNVKzBMRzVsVHJyTlM2RU1mUHQzbXpzcjZoODQ0dWtNWDdoWDZwT3pUTGI4K3pBQzZvVFBIZllVK0RhbXkzUWkyVDRVK2tKdWJuTGYwWlk4aHJJUFZ3d0hoM0hCNzd4dWtWVWswTy94SHIrQjViL3luVXlid045WUk4eFRFNXBWaG9WL016R280ZjhqNzJlM3RDeHVaVTY2elV1akRVaXdJQjdWOWdjc2NvQk1PN2RpRmU0VStLVm9RRGtyZzlXRVdVTDVPSGZjVitqUjB6TjVqUk51blFoL0l6U2VjdHl6VHpBa3VlL1h6ejhlSDUvcjhlNzhMZXc3d3A1YVBmL2UzNGVtT0Y4VG1sVitoWDlUTWF0aXRnWDN0OWZhRlE1OVRqck5TNk1NeXl2d0RVcmpBWlJaUXZNOTA4TUs5UXA4VWk0RURFbmw5bUFlVXJYUEhmWVUrRGZqQ0NMZFBoVDZRa3llcjgyM25MVXMxUDJ3K2dlVitWM2hzd0wvOS8vcjlobXI4dDN1Rk94TDVwbldiQmJGNTVWZm9GemV6UHQwVER6dTVnWDN0eCswTGh6cW5IR2VsMElkbGxQa2ZUK1VDbDNtQUR3NHA5S0h4TXYvakNiMCt6QVI4Y0VpaEQwdjJ6eVBlUGhYNlFFNU9kTjZ5VEdkUFlKay8xbnRQTjVHL2YrN1NpcVQ0Lys4WXJrdnNwOVBiZkI3bWxWK2hYOXpNK25SRVEvdmFWWG8vWVc5ZjJOMVpLZlJoQ1Y0TSs2ZDBnY3RNb0VqencwYzdmT0Zlb1U4cVhnejdKL2I2TUJjb1QvWHRoODRlOXhYNkROSFZzY2xNVmVnRExORi9jOTZ5ekE5WWJqUGc4dTQ1aEFMcmo0NWN6T052R1M1TThLZlQyM3dlNXBWZm9WL2t6UG84MzF1L3hyS3VXM1BkZk11K3NMT3pVdWpEVXNyOGZWTzd3R1V1VUp3WHdvYzdmdUZlb1U4cVpmNitDYjQrekFiSzhrTG85SEZmb2MrUTNCWFdiR0g3Vk9nRHVmaUo4NVpsdW03QVpkMnNkenVEWWI0LzNLYjMyT3VFazNzbFUycmZ0Rzc3ZVpoWGZvVitrVFBydzhVMXI0bGVYSFA5YkdWZjJObFpLZlJoQ2QrVzNUdkZDMXhtQTBWNUxuekFoWHVGUGtsOFczYnZSRjhmNWdQbGVDNTAvcml2MEdjSXFwK3UzTEtsN1ZPaEQrVGlRODVibHVuekF5N3JKUTA4bDh2Q2w4SXpDZjkwZXR2UHc3enlLL1NMbkZrZjNsdGpXVC9hKzRiN0pqWFgwZFgyaFoyY2xVSWZjdnEyclBsQU1lYUczVnkyVitqajI3SUtmZWlFdWNGeFg2SFBjRDZFdDF1TDI2ZENIOGpCUTdITFd0NTV5ekp0TWNCeTdwUjh1Vkp1UVd4ZStSWDZSYzVzR1I2SXhWaXV4dkplM3Z0M1I5VmNUM3ZiRjNaeVZncDlXTVR6WWMrVUwzQ1pFUlRoNmZBMmwrd1YrclR1K2VwK1g0bS9Qc3dKOHZkMGNOeFg2RE1jQjdXOGZTcjBnUno4by9PV1picHp3T1g4bm9LNGxlZGhYdmtWK3NYT2JGajczL2h2MTV2ejB1MGZxMy8zdS9pZkp0VllWU3ZFdjNuY3ZyQlRzMUxvdzh2Sy9OMVR2OEJsVHBDOUo4SmJYSzVYNkpORW1iOTdCcThQczRMOGZ4cmNjVitoejNDY21NRDJxZEFIY3ZnRnN2V2R0eXpUZVFNczQycTk5YXNnSHYzek1LLzhDdjFpWjdZVVZlRzdjWTNsL2R6TC92M09OZGZYc2ZhRm5acVZRaDhXdVkvMSszSzR3R1ZXa0xYWllicEw5UXA5V2xmZHgvcDltYncrekF2eU5UczQ3aXYwR1k0Zmo5WDRTVXlGUHRCaDV6dHY2Y3VSQXl6alhsbVVLMlVXeE9hVlg2RmY3TXlXNGdjMWwzZld5Lzc5UDlmODk1dk5lZW1lN3ZhRjNaaVZRaC9DcytIZHVWemdNaS9JMXFOaEc1ZnBGZnEwN3RudzdveGVIMllHZVhvME9PNHI5Qm1PVzhLMFJMWlBoVDZRdWo5MzN0S1hEd3l3akNjb2lGdDdIdWFWWDZGZjdNeVdZbzhheS9xNnhmejdaNnBycERYWDJZL3RDenN6SzRVK25UY3Y3SmJUQlM0emd5dzlHRjdyRXIxQ245Yk5DN3RsOXZvd044alBnOEZ4WDZIUGNGVDNtOXcwb2UxVG9RK2s3RmJuTFgxNy9RRExlSG5Odi9ITGh0YjF3eDBzaU0wcnYwSy8ySmt0d2NQeFQ2ZlUrQnRMK2duMi9XcysxOTN0Q3pzeks0VStuVFkzN0pMYkJTNXpnK3pjRXpaemVWNmhUK3ZtaGwweWZIMllIZVRsbnVybjlCemRGZm9NN1JZNU95YTJmU3IwZ1pUOW5mT1d2cjFxZ0dXOFcwSGNXa0ZzWHZrVitzWE9iQW1PcWZFbkpzZC9mLzhTSHVmcW1rOTNTdnliQit3TE96RXJoVDZkTlNlOFBjY0xYR1lIV2JramJPVFN2RUtmMWxWNWU2YXZEL09EZk53UkhQY1YrZ3pQWHllNGZTcjBnVlE5MCtidFNUSmNYMnNNc0l5L1Z4QzNWaENiVjM2RmZyRXpXNHdGZFQ3VUhmL3RPNWJ4ZUp2VmZMNWZzaS9zeEt3VStuVFNNMkhuWEM5d21SOWs0NWF3cnN2eUNuMlN1TEMxYzhhdkR6T0VQRlQzK0hiY1YrZ3pQRjlOZFB0VTZBT3AraWZuTGJYS3k2a0RMT1B6Q3VKMkNtTHp5cS9RTDNsbWkzRjV6Y2MvZlJtUGQzVE54OXNnekxjdkxIdFdDbjI2Nkttd1E4NFh1TXdRc2pBcnJPV1N2RUtmMWowVmRzajg5V0dPa0w1WndYRmZvYy93L0d0c0NwTVUrZ0ROM2dkWm9WOTdHZWNxaUxNcTlNMHJ2MEkvaTVrdHhvZHJQUFpLdld0VlMzdTgrK0kvblZ6ek9WOWdYMWoyckJUNmRNMlQ0YzI1WCtBeVIwamVMOEpxTHNjcjlHbmRrK0hOQmJ3K3pCTFM5b3ZndUsvUVozaHVES3NrdkgwcTlJRVVYZXU4cGJZMUIxakdCK1lvaU5zcWlNMHJzMEsvNUptOXpPTjFTdkg0Ny8reXo4ZmRwZVp6M3MyK3NQaFpLZlRwakNmQ20wcTR3R1dXa0xTZmhWVmRpbGZvMDdvbndwc0tlWDJZSjZUclo4RnhYNkhQOER3VTFrOTgrMVRvQXluYXgzbExiWnNPc0l5L0xyUWd2cXVKVzk4TmVibk1LNjk1RlQyemx6bXU1bU5mMnVmanpxajV0Q2NOdUcxMFpVNGx6RXFoVHllTWgrMUx1Y0JsbnBDc0s4TXFZNkxRcDIzallmdUNYaDltQ21tNk11VnZFU3YweWREY0hJN2ZDbjBnUVkvRjdta0Y1eTIxYlRmQU1sNWVhRUU4cTRrUDZRMTV1Y3dycjNrVlBiT1hlVTJOeDEwcnZGRGp2ZkcwbXMvN0VQdkNvbWVsMEtkNHM4TjJZd1hGVENGSlB3Z3J1Z1N2MEtkMXN3YzVHVkhvQXpYOUlEanVLL1FabmdYaFE1bHNud3A5SURWZmRkNHlrRDBIV01hakN5MklyMjVnL2Q0NndQTjR4THlLbVZmUk0xdkVWVFVmOTFNMWwrOS8xSHo4cW9SK3pyNncyRmtwOUNuYTQySGIwaTV3bVNzazU0S0Y0OU9uam9sQ243WTlIcll0OFBWaHRwQ1dDOFpxM0hkUEZQcjA1ZkNNdGsrRlBwQ1NGOE1temxzRzhzVUJsckh1Zlk5dnJIN1JhVmthS0xGV3JQbDQ1emF3Zm44eXdISTlhVjdGekt2MG1mM1JYOVY4NkJYNmViNkxQTzhWQm5qdVo5c1hGanNyaFQ3RmVpeThyc1FMWEdZTFNUbG40ZmowS1M2OUsvUnAvMmNtdytzS2ZYMllMNlRqbkhoWk91NHI5Qm11NzJhMmZTcjBnWlJjNHJ4bFlOOGJZQmxYYmVJYmxRMlVXSDlTOC9FT2JXRDlmclBtWWszcWZVREZ2TXFZVitreisrUHRIbGRNOEwzcWp2YUZ4YzVLb1UrUkhnbGJsWHFCeTN3aEdhY3ZISjgrMldWM2hUNnRxMzdtYmF1Q1h4OW1ER2s0UFY2U2p2c0tmWWJybXJFRTd2dXMwQWN5OWk3bkxRUDczWURMZVhvR0pkWm1OUi92M1EyczMvMkhmRjNJdlBLYVYra3pHK1JERUtQY0gvL0d2ckRJV1NuMEtjNUQ0YlVsWCtBeVkwakN0eGVPVDUva2tydENuOVk5RkY1YitPdkRuS0Y5MzY2K2hlS0lyZEJucU82dTdoMlo0ZmFwMEdkSjdndm5oNXVzQzBia3JwVGVuMlM2RHJjY1lEbTN5YURFMnFubTQwMEw4NGE0VEF2cTNnb2kvdnN0ekt1NGVaVThzNFVwZjdGa1R2Mzd2NWM4cDlKbXBkQ25HQStHTFVxL3dHWE8wTHF2dTlTdTBDY0pEMVlua1IxNGZaZzF0TXR4WDZIUDhEMFZ0czUwKzFUb3M3QjNBZm1TNnI2ejRUMkwvbHh5OVkxcDY0Y1IrUWZuTFJQMmhRR1g5YnpFUzZ4UER2Q1lNNGU0VElQY2ovMkQ1bFhjdkVxZTJUV0p2MSt0UHZReHg3Nnd5RmtwOUNuQy9lSFZYYmpBWmRiUXFxKzR6SzdRSnduM2gxZDM1UFZoM3RBZXgzMkZQc00zdi9xcDJJeTNUNFYrOTh3T2wxWEhoTEJIMkdBWm0wbDFYK0hmV204MHJQcDI3aHJPV3liczN3ZGMxdFY3NTZTcGxsZ25EdkNZdXd4eHZlNDl3TjgvMHJ5S20xZkpNOXN2Zy9lc3A5b1hGamtyaFQ3WnV6ZHMycFVMWE9ZTnJUbmNKWGFGUGttNE4yemFvZGVIbVVNN0hQY1YralRqMDVsdm53cjk4bjg5NHFwd1hQaEkzZnNhTDdLZGZNSzZwR0ZuT0c4Wm10Y1B1THc3aHVjU0xiR3VIM0NaL21VSXkzUFYyQUMzZ29oLzkzM3pLbkplSmM3c3liQnlCdTladDdjdkxIWldDbjJ5ZFhmWXBFc1h1TXdjV25Hd3krc0tmWks1Mys0bUhYdDltRHVNbnVPK1FwOW1uRnpBOXFuUUw4ZmNjRzA0SWV6YnUzL3M1Q0Z0Snl2M3Z0bHZQZE9VTnpwdkdacXpKckRNNyszdFMxSXJzYXA3b3E4M3dPT3VIZTZid0xMODV5Qy9wTmZiWjg0enJ5TG5WZUxNVHNyb2ZldjFIZDhYbGpvcmhUNVp1aXRzMUxVTFhPWU9JN1VnZkhKTUZQcWs0SzZ3VVFkZkgyWVBvN05na0h0WWlrS2Z2bHdSNDUyaTBLY2x6L1V1bEo0Y1BoYTJiWHA3akwveFZldWRobHp2dkdXb1hnZ2JUMkM1dDV2Z2JUWk9hS0RFcWh3dzRQSnNITzRjWURrZUNWc1ArRGMvWUY3RnpxdkVtYjArby9ldEgrdjRhNnZVV1NuMHljNGRZWU94RHNic1lXUmVEUHU1cks3UUp3bDM5SEcvVW9VK01CRXY1bkIvUFlVK21icTFtbXNoMjZkQ1AzM3p3MDNodEhCZ2VFT01ibW9MMjhyNjRYbnpvQUYvNDd4bDZNNmU0T0pQclg3aEtUeFE0MjlXLyszK0E2N3JmZ3JpbjA5Z2x0VjlzYi9WSy9qNitVRHNtWU44dzN5UnYzZXhlUlU5cjVKbTlvdk0zcmRXdjZid1JFZGZXNlhQU3FGUE5tNEw2NDExTk9ZUEkvRkMrRXVYMUJYNkpPRzJpWnhzS3ZTQlByK040TGl2MEtjWnN3ZjVPVmVGUGpWK1dlVzIzbHcrRTk2YTByMVNxd3ZqWnNTUWpZZVZuTGMwNGwxRFdBM0x4ZVBzR280TC94YnU3LzBNZGZWQm84ZkRMZUdNc0U5WWNRTHIrdUUrbDJtbkNjNzBWYjF5N3ZMZUwrWTkzVnVlNmxaNFY0ZkRlcmNybWNqZjJMSzNMemV2c3VkVnlzeitlODNIT1gzSSs2a0xCMWlXYjNYMHRkV0ZXU24wU2Q1dnc3cGR2c0JsRzRER1BSZDJkemxkb1U4U3FwL3JXcmZqcncvYkFUVC9NOHlPK3dwOW1sRjlPL2x0aFcyZkN2MTJWYVhFdjRSRHd0dkRxb2x2TDI4d000YnMvemh2YWN3OVlaVk1qa1g5RnNRL3ltQlp6akN2VHN5cmhKbFZINUI0UlkzSFdLWDNiNGI5UWZTMWF5N0xWaDE4YlhWbFZncDlrblp6V0h1czQ3RWRRS1BtaFhlTmlVS2ZGTnhjOTgydlFoK29hZDZRdm9FZ0NuMHkrbGxvaFg0Mkhnd1hoU1BDTzhNYW1XNHoxNWdsUS94RmlzMmR0elRxZTdFb2t3b3FpQ3NmU25nNWRwN0F0NzNOSzc5NTVUNnpmNnI1R1BzMnRKLzYzQURMYzNYSFhsdGRtcFZDbnlUZEZOWnllVXVoRHcxNkpyekRYa2FoVHhLcSs1NDY3aXYwb1VuUEJNZDloVDdOT2E3UTdWT2gzNHpId2cvRGw4UDdTL3FGcGxpV3ZjeVhJYm5NZWN0SUhKdjRldjZMbXFYcW85VTkxaE5janBYQ0hlYlZ1WG5sUExNMzFIeWNLNXI2SmNzQmxtbnZqcjIydWpZcmhUNUptUlhXZEdsTG9ROE5laks4MVI1R29VOFNaZ1hIZllVK05Pbko2ajdMOWpBS2ZScHpjWXh5c2tLZkpmaDl1REw4cjE3WnZVbmh1N1hsZWo5ZmEvWk0xTzdPVzBibVU0bXU0N1hESXdNc3p4WHh6NWRQYUZFbXhYTTYxN3c2TzY4Y1p6YXI1dU5zR0Y1c2NCLzE1cHFMTnJWMzcvb3V2TGE2T2l1RlBrbTRJYXcrSmdwOWFNNTRlSU85aTBLZkpOeVE0cWZSWFJpRG9velgvY1MrS1BTcC9jRzhWeFM4ZlNyMDYvOGF5ay9ETjNyZk9OcGlMSU9mY0cxZ3UvbXNiWUVKdXEvNmNJanpscEU2SnFYOVZmV2g5M0RqQkpibnJGU1dKNTdMMTh5cjgvUEtiV1lIMW55c3d4cmVQNTB5d1BJZDI1SFhWcGRucGRDblZiOE1xN21rcGRDSEJqMFd0clZuVWVpVGhGOEd4MzJGUGpUOWs4Nk8rd3A5bWxQZHgzTER3cmRQaGY2U1BSdCtIazRLKzRXdHh3cjlwWVlCdHB0cDRXbmJDQk53dVBPV1ZsVDcvSlVTV0xmcmg1dUhzRHhuaHhWYlhKVHFGMHVPTnkvenlteG1WYWJWZkx4YkcxNXZUNFZWYWo2bnpXcmUvaUhIMTVaWktmUnB5WFZoMnBnbzlLRTVENFV0N1ZVVStpVGh1cnB2dWhYNlFFMFBCY2Q5aFQ3Tm1SZmUySUh0VTZIL2toZDZ2OFp3U2pnZy9PbFlXajhQbk9LMmM0THRoZ0U5WC8yOHNQT1cxbFQzRGQrNXhmWDZvVEI3eU9mZTY3V3dIS3VGSDVtWGVXVTRzOU5yUHQ2YlJyVGU5aHRnV1g5YytHdkxyQlQ2dE9EYXNLclRQWVUrTk9qZThHcDdGSVUrU2JnMk9PNHI5S0ZKOXdiSGZZVSt6ZnBJUjdiUExoYjYxWDFGYndsblZQZFNEWC9XOGpjR2M5MTJObXY0SHEyVTZ4em5MYTJydmluNWY4TTZJMXlmVzRidk5iUThUNFNEeGtiMEt5cnh0L1lOajVxWGVXVTZzN2ZVZk54dmoyaWRYVDNBTXU5ZStHdkxyQlQ2ak5oUHd5dWQ2aW4wb1VGM2hvM3RUUlQ2SktHNnA2cmp2a0lmbW5SbmNOeFg2Tk9zTDNabyt6eXJJL3ZOYzNyM2ZkKzVlcTl1enpTMDdlY2krd3NHc0tQemxxUnVMVklWUUs5cWNEMitNY3dZMFFlQWJ1eDlJRzlLQTRzeU9SNzd2YjF6ZnZNeXIxeG5kblBOaDE4aC9zMzRDTmZYNWpXZlgzVWJoUWNLZlcyWmxVS2ZFYnNxckRJbUNuMW96bS9EZXZZa0NuMlNjRlhkKzBncDlJR2FmdHZHVDFTS1F0ODNSeFg2R2Jrdi9HczROT3hhL2NTdXZWQ2oyOC9iN0RPbzZkZk9XNUkwUDF3ZURxenU2VHlFSW5YYmNQZ0k3dVc4SlBlSEw0WHA4WHdtVFhBN2VGMzRRdS9EWWVabFhyblA3R2ZWQjFkck9HM0U2K21ITlo5ZjVZWkNYMXRtcGRCbmhLNE1LenU5VStoRGcyNEtmMkl2b3RBbkNWY0d4MzBYeHFCSk53WEhmWVUremZyM3J2MzBldWFGL3NQaDB0NEZ3dmZZUjdhMkRmM0t2b01hUHVtOEpZdWY0Ni9lZDU0WlBoZDJDMXVIamFyM05MRnFwbFRIeXJCRzJLUjN6K1o5d2orR0MwZjhEZEYrVkQrMVBqTWMxYnRuOWV0N3k3SjZMTXZVc0h6di91b2JobTNDQjhOaHZlUGpBK1psWG1abVgyaE8zYUxRNzU3THdrcE82eFQ2MEtEcncrcjJJQXA5a25CWmNOeDNZUXlhZEgzdklwWW85R25PdldIdERtNmZ1UlQ2czN2dnVZNEplMVFYOHUxZGt0bUcvdHIrZ3o0OWxkTXRMOHdMQUJUNmxPMUhZVVduZEFwOWFOQTFZWnE5aDBLZkpQeW9hOS9rYzJFTVJ1NmE0TGl2MEtkWlQxZmY4dXJvOW5sV29xVmZkU3VqcjFYMzFnMmIyWk1rbmFtOVgwdXdMMkZaVG5UZUFnQW85RW5CcFF2SHA2L2dYRTZoRHczNlNYVk1zZWRRNkpPRVMyUGNqdnN1akVHVGZwTFROOWxFb1orcEY4UDdPcng5dGwzb3p3M1hoaFBDUjhPVzhiUW0yM05rdHgwZFpWOUNIN1p5M2dJQUtQUnAyMFVMeDZkUGRScW4wSWVHZndIRXozb3I5RW5EUldNdjNiOU5YQmlESm44QnhIRmZvVS96RHU3NDlqbktRdis1Y0VNNE9YdzhiQnRQWVlxOVJCSGIwVnBobnYwSlMzR1Y4eFlBUUtGUDJ5NVlPRDU5ZWFkd0NuMW8wSVUrTktUUUp4a1h4SmdkOTEwWWd5WmQ2RU5EQ24xRzRoVGJaMk9GL3Z6dzYzQmFPREM4Y2N3dkc1VytMWDNIUG9XbCtMRHpGZ0JBb1UrYnpsczRQdDBueWhYNjBLU1o5ak1LZlpKeG5tK1N1VEFHRFp0cFA2UFFaelMzdFBBQnZhRVYrZ3ZDYldGRytFellJYXpzMWQrNWJXbHIreFdXNE9FYzk3Zm1CZ0FLZlpSc290Q0hmcDBSKzVubDdDa1UraWpaRlByUUNXZkV5OFJ4WDZGUDgyNFBxOXM2Qnk3MDc2NCs1QmdPQ2U4STA2eEo2VzFQbDl1L3NCaGZkdDRDQUNqMGFjc01KWnRDSHhwMmN1eG5KdGxMS1BSSndnd2xtd3RqMExDVDR5WGl1Sy9RcDNuallRdGJadCtGL29QaG9uQmtlR2RZdzFxVHBXeFA3N0dQWVRHMzM5akFlUXNBb05DbkRXY3VISjgrMmFtYVFoOGE5QTE3QjRVK3lUZ3p4dXE0NzhJWU5NbHh2K3o5M29yaGF5UmpCMXZsRWd2OXg4TVB3OUhoL1dGZGEwaHFabEpzTjdjNnJyT0k4NTIzQUFBS2ZkcHdtakpmb1E4Tk84YWVRYUZQTWs1VDVyc3dCZzF6M0JlUk5vL0xlNFM5d2liV2hneHBtenJRc1oxRi9MbnpGZ0FncDBKL3BUQ0w3QjN2NTY4Vit0Q3dJKzBWaXJpSXRWS1lSZmFPSC9QejF5Nk1RYk1jOTBWRXBMVDNlaXYzYm0zaE9NK3R6bHNBZ0t3S2ZSRlphcUYvSy9BSEI5c2ppRWdITHZMZUN2eUI0NzZJaUpUNmZtKy9jQ3FkdDd0Q0h3QlE2SXVJaUlpSWlJaUlpSWlJeUZDajFBQUFoYjZJaUlpSWlJaUlpSWlJaUNRWXBRWUFLUFJGUkVSRVJFUkVSRVJFUkNUQktEVUFRS0V2SWlJaUlpSWlJaUlpSWlJSlJxa0JBQXA5RVJFUkVSRVJFUkVSRVJGSk1Fb05BRkRvaTRpSWlJaUlpSWlJaUloSWdsRnFBSUJDWDBSRVJFUkVSRVJFUkVSRUVveFNBd0FVK2lJaUlpSWlJaUlpSWlJaWttQ1VHZ0NnMEJjUkVSRVJFUkVSRVJFUmtRU2oxQUFBaGI2SWlJaUlpSWlJaUlpSWlDUVlwUVlBS1BSRlJFUkVSRVJFUkVSRVJDVEJLRFVBUUtFdklpSWlJaUlpSWlJaUlpSUpScWtCQUFwOUVSRVJFUkVSRVJFUkVSRkpNRW9OQUZEb2k0aUlpSWlJaUlpSWlJaElnbEZxQUlCQ1gwUkVSRVJFUkVSRVJFUkVFb3hTQXdBVStpSWlJaUlpSWlJaUlpSWlrbUNVR2dDZzBCY1JFUkVSRVJFUkVSRVJrUVNqMUFBQWhiNklpSWlJaUlpSWlJaUlpQ1FZcFFZQWRNOS9BV2lrN0VncjQ5WXVBQUFBQUVsRlRrU3VRbUNDIiBmaWx0ZXI9InVybCgjZ3JlZW4pIi8+PC9zdmc+";
		// src/client/assets/terrain-full.svg
		var terrain_full_default = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI5MDIiIGhlaWdodD0iNTUzIiB2aWV3Qm94PSIwIDAgOTAyIDU1MyI+PHBhdGggZD0iTTMxMS44IDE1MkwzMTIgMTUxLjlMMzE2IDE1MC42TDMyMCAxNTBMMzI0IDE1MC42TDMyNiAxNTJMMzI4IDE1NC45TDMyOC40IDE1NkwzMjkuMiAxNjBMMzI5LjUgMTY0TDMyOS42IDE2OEwzMjkuNCAxNzJMMzI4LjkgMTc2TDMyOCAxODBMMzI4IDE4MC4xTDMyNi42IDE4NEwzMjQuOCAxODhMMzI0IDE4OS4zTDMyMi4zIDE5MkwzMjAgMTk0LjlMMzE5IDE5NkwzMTYgMTk4LjlMMzE0LjUgMjAwTDMxMiAyMDEuN0wzMDggMjAzLjZMMzA2LjYgMjA0TDMwNCAyMDQuNkwzMDAgMjA0LjlMMjk2IDIwNC40TDI5NC43IDIwNEwyOTIgMjAzTDI4OCAyMDAuNkwyODcuMyAyMDBMMjg0IDE5Ni40TDI4My43IDE5NkwyODEuNyAxOTJMMjgwLjcgMTg4TDI4MC43IDE4NEwyODEuNiAxODBMMjgzLjMgMTc2TDI4NCAxNzQuOUwyODYuMSAxNzJMMjg4IDE2OS44TDI4OS43IDE2OEwyOTIgMTY1LjhMMjk0LjEgMTY0TDI5NiAxNjIuNEwyOTkuMSAxNjBMMzAwIDE1OS4yTDMwNCAxNTYuNEwzMDQuNyAxNTZMMzA4IDE1My45TDMxMS44IDE1MiIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjZmZmZmZmIiBzdHJva2Utd2lkdGg9IjEuMSIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIiBzdHJva2Utb3BhY2l0eT0iMSIvPjxwYXRoIGQ9Ik04MC4zIDM2TDg0IDM1LjJMODUuMSAzNkw4OCAzOS44TDg4LjEgNDBMODggNDAuMkw4NCA0MS4zTDgyLjIgNDBMODAuMyAzNk0xNDUuNiA3NkwxNDggNzUuNEwxNDguNSA3NkwxNDggNzdMMTQ1LjYgNzZNMzA3LjYgMTI0TDMwOCAxMjMuOUwzMTIgMTIzLjFMMzE2IDEyMi40TDMyMCAxMjEuOEwzMjQgMTIxLjNMMzI4IDEyMC44TDMzMiAxMjAuNUwzMzYgMTIwLjNMMzQwIDEyMC40TDM0NCAxMjAuNkwzNDggMTIxLjJMMzUyIDEyMi40TDM1NS43IDEyNEwzNTYgMTI0LjJMMzYwIDEyNy43TDM2MC4zIDEyOEwzNjIuMyAxMzJMMzYzLjEgMTM2TDM2Mi45IDE0MEwzNjIuMSAxNDRMMzYwLjkgMTQ4TDM2MCAxNTAuNkwzNTkuNSAxNTJMMzU4IDE1NkwzNTYuNSAxNjBMMzU2IDE2MS40TDM1NS4xIDE2NEwzNTMuOSAxNjhMMzUyLjcgMTcyTDM1MiAxNzQuNUwzNTEuNiAxNzZMMzUwLjQgMTgwTDM0OS4xIDE4NEwzNDggMTg3TDM0Ny42IDE4OEwzNDYgMTkyTDM0NC4yIDE5NkwzNDQgMTk2LjRMMzQyLjIgMjAwTDM0MCAyMDRMMzQwIDIwNEwzMzcuNiAyMDhMMzM2IDIxMC41TDMzNSAyMTJMMzMyLjEgMjE2TDMzMiAyMTYuMkwzMjguOCAyMjBMMzI4IDIyMC44TDMyNCAyMjMuOUwzMjMuOSAyMjRMMzIwIDIyNS44TDMxNiAyMjYuOUwzMTIgMjI3LjRMMzA4IDIyNy41TDMwNCAyMjcuM0wzMDAgMjI2LjlMMjk2IDIyNi4yTDI5MiAyMjUuMkwyODggMjI0TDI4OCAyMjRMMjg0IDIyMi40TDI4MCAyMjAuNEwyNzkuMyAyMjBMMjc2IDIxNy44TDI3My43IDIxNkwyNzIgMjE0LjVMMjY5LjYgMjEyTDI2OCAyMTAuMUwyNjYuNSAyMDhMMjY0IDIwNEwyNjQgMjA0TDI2Mi4yIDIwMEwyNjAuNiAxOTZMMjYwIDE5My45TDI1OS41IDE5MkwyNTguNiAxODhMMjU4LjEgMTg0TDI1Ny45IDE4MEwyNTggMTc2TDI1OC41IDE3MkwyNTkuMyAxNjhMMjYwIDE2NS4zTDI2MC40IDE2NEwyNjIgMTYwTDI2My44IDE1NkwyNjQgMTU1LjdMMjY1LjkgMTUyTDI2OCAxNDguNEwyNjguMiAxNDhMMjcwLjggMTQ0TDI3MiAxNDIuM0wyNzMuOCAxNDBMMjc2IDEzNy44TDI3OCAxMzZMMjgwIDEzNC42TDI4NCAxMzIuMUwyODQuMiAxMzJMMjg4IDEzMC4yTDI5MiAxMjguNUwyOTMuMyAxMjhMMjk2IDEyNy4xTDMwMCAxMjUuOUwzMDQgMTI0LjhMMzA3LjYgMTI0TTUzNSAzODhMNTM2IDM4Ny44TDU0MCAzODcuNkw1NDQgMzg4TDU0NC40IDM4OEw1NDggMzg4LjZMNTUyIDM4OUw1NTYgMzg5LjRMNTYwIDM4OS42TDU2NCAzODkuOUw1NjggMzg5LjlMNTcyIDM4OS41TDU3NiAzODguOUw1ODAgMzg4LjFMNTgwLjkgMzg4TDU4NCAzODcuN0w1ODggMzg3LjZMNTkwLjYgMzg4TDU5MiAzODguM0w1OTYgMzkwLjdMNTk3IDM5Mkw1OTguMyAzOTZMNTk3LjggNDAwTDU5Ni4xIDQwNEw1OTYgNDA0LjFMNTkyLjEgNDA4TDU5MiA0MDguMUw1ODggNDEwLjJMNTg0IDQxMS43TDU4MyA0MTJMNTgwIDQxMi44TDU3NiA0MTMuOUw1NzIgNDE1LjhMNTcxLjcgNDE2TDU2OC4yIDQyMEw1NjggNDIwLjRMNTY2LjkgNDI0TDU2Ni4zIDQyOEw1NjYgNDMyTDU2NS40IDQzNkw1NjQuNiA0NDBMNTY0IDQ0MS45TDU2My4zIDQ0NEw1NjEuMyA0NDhMNTYwIDQ0OS45TDU1OC40IDQ1Mkw1NTYgNDU0LjRMNTU0LjEgNDU2TDU1MiA0NTcuNEw1NDggNDU5LjRMNTQ2LjQgNDYwTDU0NCA0NjAuN0w1NDAgNDYxLjNMNTM2IDQ2MS41TDUzMiA0NjEuMkw1MjggNDYwLjRMNTI2LjggNDYwTDUyNCA0NTguN0w1MjAuMyA0NTZMNTIwIDQ1NS43TDUxNy4yIDQ1Mkw1MTYgNDQ5LjdMNTE1LjIgNDQ4TDUxNC4yIDQ0NEw1MTMuOCA0NDBMNTE0LjEgNDM2TDUxNS4xIDQzMkw1MTYgNDI5LjRMNTE2LjcgNDI4TDUxOSA0MjRMNTIwIDQyMi40TDUyMi4xIDQyMEw1MjQgNDE3LjVMNTI1LjcgNDE2TDUyOCA0MTMuMkw1MjkuNCA0MTJMNTMxLjkgNDA4TDUzMiA0MDcuNUw1MzIuNiA0MDRMNTMyIDQwMS43TDUzMS42IDQwMEw1MzAuMyAzOTZMNTMwLjMgMzkyTDUzMiAzODkuOEw1MzUgMzg4IiBmaWxsPSJub25lIiBzdHJva2U9IiNmZmZmZmYiIHN0cm9rZS13aWR0aD0iMS4xIiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiIHN0cm9rZS1vcGFjaXR5PSIxIi8+PHBhdGggZD0iTTQxIDBMNDAuMiA0TDQwIDcuOUw0MCA4TDQwIDguMUw0MC4zIDEyTDQwLjkgMTZMNDEuOCAyMEw0MyAyNEw0NCAyNi43TDQ0LjUgMjhMNDYuMyAzMkw0OCAzNS4yTDQ4LjQgMzZMNTAuNyA0MEw1MiA0MS45TDUzLjQgNDRMNTYgNDcuNUw1Ni40IDQ4TDU5LjkgNTJMNjAgNTIuMUw2My44IDU2TDY0IDU2LjFMNjggNTkuN0w2OC40IDYwTDcyIDYyLjhMNzMuNiA2NEw3NiA2NS43TDc5LjQgNjhMODAgNjguNEw4NCA3MC44TDg2IDcyTDg4IDczLjFMOTIgNzUuNEw5My4yIDc2TDk2IDc3LjdMOTkuNyA4MEwxMDAgODAuMkwxMDQgODNMMTA1LjIgODRMMTA4IDg2LjNMMTA5LjkgODhMMTEyIDkwTDExNC4xIDkyTDExNiA5My43TDExOC40IDk2TDEyMCA5Ny4zTDEyMy4yIDEwMEwxMjQgMTAwLjZMMTI4IDEwMy4zTDEyOS4xIDEwNEwxMzIgMTA1LjZMMTM2IDEwNy43TDEzNi43IDEwOEwxNDAgMTA5LjNMMTQ0IDExMC44TDE0Ny45IDExMkwxNDggMTEyTDE1MiAxMTIuOUwxNTYgMTEzLjVMMTYwIDExMy43TDE2NCAxMTMuM0wxNjggMTEyLjNMMTY4LjYgMTEyTDE3MiAxMTAuMUwxNzQuNiAxMDhMMTc2IDEwNi40TDE3Ny43IDEwNEwxNzkuNyAxMDBMMTgwIDk5LjNMMTgxLjEgOTZMMTgyLjEgOTJMMTgyLjcgODhMMTgzIDg0TDE4Mi45IDgwTDE4Mi40IDc2TDE4MS41IDcyTDE4MC4xIDY4TDE4MCA2Ny43TDE3OC4xIDY0TDE3NiA2MUwxNzUuMyA2MEwxNzIgNTYuNkwxNzEuNCA1NkwxNjggNTMuNEwxNjYgNTJMMTY0IDUwLjhMMTYwIDQ4LjZMMTU4LjkgNDhMMTU2IDQ2LjdMMTUyIDQ1TDE0OS40IDQ0TDE0OCA0My41TDE0NCA0Mi4xTDE0MCA0MC43TDEzOCA0MEwxMzYgMzkuM0wxMzIgMzcuN0wxMjguNSAzNkwxMjggMzUuN0wxMjQgMzMuMkwxMjIuNSAzMkwxMjAgMjkuNkwxMTguNSAyOEwxMTYgMjQuNUwxMTUuNiAyNEwxMTMuNCAyMEwxMTIgMTYuOEwxMTEuNyAxNkwxMTAuMiAxMkwxMDkgOEwxMDggNC4xTDEwOCA0TDEwNi43IDBNODE1LjggMEw4MTYgMC4yTDgyMCAyLjhMODIyLjYgNEw4MjQgNC41TDgyOCA1LjFMODMyIDQuOUw4MzUuNSA0TDgzNiAzLjhMODQwIDEuMUw4NDEuMSAwTTI0MS44IDEwOEwyNDQgMTA3LjVMMjQ4IDEwN0wyNTIgMTA2LjdMMjU2IDEwNi44TDI2MCAxMDdMMjY0IDEwNy40TDI2OCAxMDcuOEwyNzAuNyAxMDhMMjcyIDEwOC4xTDI3NiAxMDguNEwyODAgMTA4LjVMMjg0IDEwOC41TDI4OCAxMDguM0wyOTIgMTA4LjFMMjkyLjYgMTA4TDI5NiAxMDcuN0wzMDAgMTA3LjRMMzA0IDEwNy4xTDMwOCAxMDYuOEwzMTIgMTA2LjVMMzE2IDEwNi4zTDMyMCAxMDZMMzI0IDEwNS43TDMyOCAxMDUuNEwzMzIgMTA1LjJMMzM2IDEwNC45TDM0MCAxMDQuN0wzNDQgMTA0LjdMMzQ4IDEwNC45TDM1MiAxMDUuM0wzNTYgMTA2TDM2MCAxMDcuMUwzNjIuOCAxMDhMMzY0IDEwOC41TDM2OCAxMTAuM0wzNzEuMSAxMTJMMzcyIDExMi42TDM3NiAxMTUuNkwzNzYuNSAxMTZMMzgwIDExOS43TDM4MC4yIDEyMEwzODIuOCAxMjRMMzg0IDEyNy4xTDM4NC40IDEyOEwzODUuMSAxMzJMMzg1LjMgMTM2TDM4NC44IDE0MEwzODQgMTQzLjdMMzgzLjkgMTQ0TDM4Mi42IDE0OEwzODEgMTUyTDM4MCAxNTQuMkwzNzkuMiAxNTZMMzc3LjQgMTYwTDM3NiAxNjMuNEwzNzUuOCAxNjRMMzc0LjMgMTY4TDM3My4xIDE3MkwzNzIuMSAxNzZMMzcyIDE3Ni40TDM3MS4yIDE4MEwzNzAuNSAxODRMMzY5LjcgMTg4TDM2OSAxOTJMMzY4LjIgMTk2TDM2OCAxOTYuOUwzNjcuNCAyMDBMMzY2LjYgMjA0TDM2NS44IDIwOEwzNjUuMSAyMTJMMzY0LjUgMjE2TDM2NC4yIDIyMEwzNjQuMyAyMjRMMzY0LjkgMjI4TDM2NS43IDIzMkwzNjYuNiAyMzZMMzY3LjQgMjQwTDM2Ny45IDI0NEwzNjcuNyAyNDhMMzY2LjUgMjUyTDM2NCAyNTUuOUwzNjMuOSAyNTZMMzYwIDI1OS4xTDM1OC4zIDI2MEwzNTYgMjYwLjhMMzUyIDI2MS42TDM0OCAyNjEuOEwzNDQgMjYxLjRMMzQwIDI2MC42TDMzOCAyNjBMMzM2IDI1OS40TDMzMiAyNTcuOEwzMjggMjU2LjFMMzI3LjcgMjU2TDMyNCAyNTQuMkwzMjAgMjUyLjNMMzE5LjMgMjUyTDMxNiAyNTAuNEwzMTIgMjQ4LjdMMzEwLjUgMjQ4TDMwOCAyNDYuOUwzMDQgMjQ1LjNMMzAwLjUgMjQ0TDMwMCAyNDMuOEwyOTYgMjQyLjNMMjkyIDI0MC44TDI4OS43IDI0MEwyODggMjM5LjRMMjg0IDIzNy44TDI4MCAyMzYuMkwyNzkuNiAyMzZMMjc2IDIzNC4zTDI3MiAyMzIuMkwyNzEuNiAyMzJMMjY4IDIyOS43TDI2NS41IDIyOEwyNjQgMjI2LjhMMjYwLjggMjI0TDI2MCAyMjMuMkwyNTcuMiAyMjBMMjU2IDIxOC40TDI1NC40IDIxNkwyNTIuMSAyMTJMMjUyIDIxMS44TDI1MC4zIDIwOEwyNDguNyAyMDRMMjQ4IDIwMS44TDI0Ny40IDIwMEwyNDYuMiAxOTZMMjQ1LjIgMTkyTDI0NC4yIDE4OEwyNDQgMTg3LjFMMjQzLjMgMTg0TDI0Mi42IDE4MEwyNDEuOCAxNzZMMjQxIDE3MkwyNDAuMSAxNjhMMjQwIDE2Ny44TDIzOSAxNjRMMjM3LjYgMTYwTDIzNiAxNTZMMjM2IDE1NkwyMzQuMiAxNTJMMjMyLjEgMTQ4TDIzMiAxNDcuOEwyMzAuMSAxNDRMMjI4LjIgMTQwTDIyOCAxMzkuNkwyMjYuNiAxMzZMMjI1LjYgMTMyTDIyNS4yIDEyOEwyMjUuNSAxMjRMMjI2LjYgMTIwTDIyOCAxMTcuNEwyMjguOCAxMTZMMjMyIDExMi44TDIzMyAxMTJMMjM2IDExMC4zTDI0MCAxMDguNUwyNDEuOCAxMDhNNDg1LjIgMjQwTDQ4OCAyMzhMNDkxLjcgMjQwTDQ5MiAyNDEuNUw0OTIuMSAyNDRMNDkyIDI0NS40TDQ5MS44IDI0OEw0OTEuMSAyNTJMNDkwLjMgMjU2TDQ4OS4xIDI2MEw0ODggMjYzTDQ4Ny41IDI2NEw0ODUuMSAyNjhMNDg0IDI2OS41TDQ4MC4zIDI3Mkw0ODAgMjcyLjFMNDc5LjMgMjcyTDQ3NiAyNzEuMUw0NzMuNiAyNjhMNDcyLjEgMjY0TDQ3Mi4yIDI2MEw0NzMuNCAyNTZMNDc1LjIgMjUyTDQ3NiAyNTAuNEw0NzcuOCAyNDhMNDgwIDI0NC43TDQ4MC44IDI0NEw0ODQgMjQwLjZMNDg1LjIgMjQwTTY3NS44IDI1Nkw2NzYgMjU1LjlMNjgwIDI1NC4zTDY4NCAyNTMuMkw2ODggMjUzTDY5MiAyNTQuM0w2OTMuNSAyNTZMNjkyLjkgMjYwTDY5MiAyNjEuMkw2ODkuNyAyNjRMNjg4IDI2NS40TDY4NC4yIDI2OEw2ODQgMjY4LjFMNjgwIDI2OS40TDY3NiAyNjkuNkw2NzIgMjY4LjFMNjcxLjkgMjY4TDY3MC4zIDI2NEw2NzEuNSAyNjBMNjcyIDI1OS41TDY3NS44IDI1Nk01NjUuMiAzMjRMNTY4IDMyMy4yTDU3MiAzMjIuNkw1NzYgMzIyLjRMNTgwIDMyMi41TDU4NCAzMjMuMUw1ODcuNiAzMjRMNTg4IDMyNC4xTDU5MiAzMjZMNTk0LjkgMzI4TDU5NiAzMjguOUw1OTguOSAzMzJMNjAwIDMzMy4yTDYwMi4xIDMzNkw2MDQgMzM4LjZMNjA0LjkgMzQwTDYwNy43IDM0NEw2MDggMzQ0LjRMNjEwLjUgMzQ4TDYxMiAzNDkuOUw2MTMuNCAzNTJMNjE2IDM1NS41TDYxNi4zIDM1Nkw2MTguNyAzNjBMNjIwIDM2Mi41TDYyMC42IDM2NEw2MjIgMzY4TDYyMi45IDM3Mkw2MjMuNCAzNzZMNjIzLjYgMzgwTDYyMy40IDM4NEw2MjMuMSAzODhMNjIyLjUgMzkyTDYyMS44IDM5Nkw2MjAuOSA0MDBMNjIwIDQwMy41TDYxOS45IDQwNEw2MTguNSA0MDhMNjE3LjEgNDEyTDYxNiA0MTQuNkw2MTUuNCA0MTZMNjEzLjMgNDIwTDYxMiA0MjIuNEw2MTEgNDI0TDYwOC4zIDQyOEw2MDggNDI4LjRMNjA1LjEgNDMyTDYwNCA0MzMuM0w2MDEuNSA0MzZMNjAwIDQzNy43TDU5Ny44IDQ0MEw1OTYgNDQxLjlMNTkzLjkgNDQ0TDU5MiA0NDYuMUw1OTAuMiA0NDhMNTg4IDQ1MC40TDU4Ni42IDQ1Mkw1ODQgNDU0LjhMNTgzIDQ1Nkw1ODAgNDU5LjFMNTc5LjIgNDYwTDU3NiA0NjNMNTc0LjkgNDY0TDU3MiA0NjYuNEw1NzAgNDY4TDU2OCA0NjkuNEw1NjQgNDcyTDU2NCA0NzJMNTYwIDQ3NEw1NTYgNDc1LjdMNTU1LjIgNDc2TDU1MiA0NzdMNTQ4IDQ3OEw1NDQgNDc4LjdMNTQwIDQ3OS4yTDUzNiA0NzkuNkw1MzIgNDgwTDUzMS4xIDQ4MEw1MjggNDgwLjFMNTI0IDQ4MC4yTDUyMC44IDQ4MEw1MjAgNDgwTDUxNiA0NzkuM0w1MTIgNDc3LjlMNTA4LjQgNDc2TDUwOCA0NzUuOEw1MDQgNDcyLjRMNTAzLjYgNDcyTDUwMC4xIDQ2OEw1MDAgNDY3LjlMNDk3IDQ2NEw0OTYgNDYyLjZMNDk0IDQ2MEw0OTIgNDU3LjNMNDkwLjkgNDU2TDQ4OCA0NTIuM0w0ODcuNyA0NTJMNDg0LjIgNDQ4TDQ4NCA0NDcuN0w0ODAuNyA0NDRMNDgwIDQ0M0w0NzcuMyA0NDBMNDc2IDQzNy40TDQ3NS4xIDQzNkw0NzQuMiA0MzJMNDc0LjUgNDI4TDQ3NS4zIDQyNEw0NzYgNDIxLjNMNDc2LjMgNDIwTDQ3Ny4zIDQxNkw0NzguMyA0MTJMNDc5LjQgNDA4TDQ4MCA0MDUuOEw0ODAuNSA0MDRMNDgxLjggNDAwTDQ4My4yIDM5Nkw0ODQgMzkzLjlMNDg0LjggMzkyTDQ4Ni44IDM4OEw0ODggMzg1LjhMNDg5LjEgMzg0TDQ5MS44IDM4MEw0OTIgMzc5LjdMNDk0LjkgMzc2TDQ5NiAzNzQuNkw0OTguMiAzNzJMNTAwIDM3MEw1MDEuOCAzNjhMNTA0IDM2NS42TDUwNS42IDM2NEw1MDggMzYxLjVMNTA5LjUgMzYwTDUxMiAzNTcuNUw1MTMuNyAzNTZMNTE2IDM1My44TDUxOC4xIDM1Mkw1MjAgMzUwLjNMNTIyLjggMzQ4TDUyNCAzNDdMNTI4IDM0NEw1MjggMzQ0TDUzMiAzNDEuM0w1MzQuMSAzNDBMNTM2IDMzOC44TDU0MCAzMzYuNUw1NDAuOSAzMzZMNTQ0IDMzNC4zTDU0OCAzMzJMNTQ4IDMzMkw1NTIgMzI5LjlMNTU1LjUgMzI4TDU1NiAzMjcuOEw1NjAgMzI1LjlMNTY0IDMyNC4zTDU2NS4yIDMyNCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjZmZmZmZmIiBzdHJva2Utd2lkdGg9IjEuMSIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIiBzdHJva2Utb3BhY2l0eT0iMSIvPjxwYXRoIGQ9Ik0yMi42IDBMMjIuNiA0TDIyLjkgOEwyMy4zIDEyTDIzLjggMTZMMjQgMTYuOUwyNC42IDIwTDI1LjYgMjRMMjYuOSAyOEwyOCAzMS4xTDI4LjMgMzJMMzAuMiAzNkwzMiAzOS40TDMyLjMgNDBMMzQuOCA0NEwzNiA0NS43TDM3LjcgNDhMNDAgNTAuOUw0MC45IDUyTDQ0IDU1LjVMNDQuNCA1Nkw0OCA1OS42TDQ4LjQgNjBMNTIgNjMuNEw1Mi43IDY0TDU2IDY2LjhMNTcuNCA2OEw2MCA3MC4xTDYyLjMgNzJMNjQgNzMuM0w2Ny41IDc2TDY4IDc2LjRMNzIgNzkuNEw3Mi45IDgwTDc2IDgyLjNMNzguNCA4NEw4MCA4NS4yTDgzLjggODhMODQgODguMkw4OCA5MS4zTDg4LjkgOTJMOTIgOTQuNkw5My43IDk2TDk2IDk3LjlMOTguNCAxMDBMMTAwIDEwMS4zTDEwMy4zIDEwNEwxMDQgMTA0LjVMMTA4IDEwNy41TDEwOC43IDEwOEwxMTIgMTEwLjFMMTE1IDExMkwxMTYgMTEyLjZMMTIwIDExNC43TDEyMi41IDExNkwxMjQgMTE2LjdMMTI4IDExOC41TDEzMS40IDEyMEwxMzIgMTIwLjNMMTM2IDEyMS44TDE0MCAxMjMuNEwxNDEuNiAxMjRMMTQ0IDEyNC45TDE0OCAxMjYuNEwxNTIgMTI3LjhMMTUyLjUgMTI4TDE1NiAxMjkuMkwxNjAgMTMwLjZMMTY0IDEzMS45TDE2NC40IDEzMkwxNjggMTMzLjFMMTcyIDEzNC4yTDE3NiAxMzUuM0wxNzguOSAxMzZMMTgwIDEzNi4zTDE4NCAxMzcuM0wxODggMTM4LjVMMTkyIDEzOS45TDE5Mi4yIDE0MEwxOTYgMTQxLjZMMjAwIDE0My43TDIwMC40IDE0NEwyMDQgMTQ2LjJMMjA2LjIgMTQ4TDIwOCAxNDkuM0wyMTEgMTUyTDIxMiAxNTIuOUwyMTQuOSAxNTZMMjE2IDE1Ny4xTDIxOC4zIDE2MEwyMjAgMTYyLjJMMjIxLjIgMTY0TDIyMy43IDE2OEwyMjQgMTY4LjZMMjI1LjYgMTcyTDIyNy4zIDE3NkwyMjggMTc3LjlMMjI4LjcgMTgwTDIyOS45IDE4NEwyMzEgMTg4TDIzMiAxOTEuN0wyMzIuMSAxOTJMMjMzLjEgMTk2TDIzNC4yIDIwMEwyMzUuNCAyMDRMMjM2IDIwNS42TDIzNi44IDIwOEwyMzguMyAyMTJMMjQwIDIxNS45TDI0MCAyMTZMMjQyLjEgMjIwTDI0NCAyMjIuOUwyNDQuNyAyMjRMMjQ3LjkgMjI4TDI0OCAyMjguMUwyNTEuOSAyMzJMMjUyIDIzMkwyNTYgMjM1LjNMMjU3IDIzNkwyNjAgMjM4TDI2My4zIDI0MEwyNjQgMjQwLjRMMjY4IDI0Mi41TDI3MSAyNDRMMjcyIDI0NC41TDI3NiAyNDYuM0wyODAgMjQ4TDI4MCAyNDhMMjg0IDI0OS43TDI4OCAyNTEuNEwyODkuNSAyNTJMMjkyIDI1My4xTDI5NiAyNTQuOUwyOTguMiAyNTZMMzAwIDI1Ni45TDMwNCAyNTlMMzA1LjggMjYwTDMwOCAyNjEuMkwzMTIgMjYzLjdMMzEyLjUgMjY0TDMxNiAyNjYuMkwzMTguOSAyNjhMMzIwIDI2OC43TDMyNCAyNzEuMUwzMjUuNiAyNzJMMzI4IDI3My4zTDMzMiAyNzUuM0wzMzMuOCAyNzZMMzM2IDI3Ni45TDM0MCAyNzguM0wzNDQgMjc5LjVMMzQ2LjIgMjgwTDM0OCAyODAuNEwzNTIgMjgxLjJMMzU2IDI4MS45TDM2MCAyODIuNUwzNjQgMjgyLjlMMzY4IDI4My4zTDM3MiAyODMuNEwzNzYgMjgzLjJMMzgwIDI4Mi4zTDM4NCAyODAuNkwzODQuOSAyODBMMzg4IDI3Ny45TDM5MC4xIDI3NkwzOTIgMjc0LjNMMzk0LjMgMjcyTDM5NiAyNzAuMkwzOTguMSAyNjhMNDAwIDI2NS45TDQwMS44IDI2NEw0MDQgMjYxLjVMNDA1LjUgMjYwTDQwOCAyNTcuMUw0MDkuMiAyNTZMNDEyIDI1M0w0MTMuMyAyNTJMNDE2IDI0OS41TDQxOC44IDI0OEw0MjAgMjQ3LjJMNDI0IDI0Ni4yTDQyOCAyNDdMNDI5LjUgMjQ4TDQzMiAyNDkuNkw0MzQgMjUyTDQzNiAyNTQuM0w0MzcgMjU2TDQzOS41IDI2MEw0NDAgMjYwLjdMNDQxLjcgMjY0TDQ0NCAyNjcuOUw0NDQgMjY4TDQ0Ni4yIDI3Mkw0NDggMjc0LjhMNDQ4LjYgMjc2TDQ1MS4xIDI4MEw0NTIgMjgxLjNMNDUzLjcgMjg0TDQ1NiAyODcuNUw0NTYuMyAyODhMNDU5IDI5Mkw0NjAgMjkzLjZMNDYxLjcgMjk2TDQ2NCAyOTkuMkw0NjQuNiAzMDBMNDY4IDMwNEw0NjggMzA0TDQ3MiAzMDcuOEw0NzIuMiAzMDhMNDc2IDMxMC45TDQ3Ny45IDMxMkw0ODAgMzEzLjNMNDg0IDMxNS40TDQ4NS4zIDMxNkw0ODggMzE3LjRMNDkyIDMxOS43TDQ5Mi42IDMyMEw0OTYgMzIzLjRMNDk2LjQgMzI0TDQ5Ny45IDMyOEw0OTguMSAzMzJMNDk3LjYgMzM2TDQ5Ni42IDM0MEw0OTYgMzQxLjZMNDk1LjIgMzQ0TDQ5My4zIDM0OEw0OTIgMzUwLjJMNDkxIDM1Mkw0ODguNCAzNTZMNDg4IDM1Ni41TDQ4NS41IDM2MEw0ODQgMzYyTDQ4Mi41IDM2NEw0ODAgMzY3LjFMNDc5LjMgMzY4TDQ3Ni4yIDM3Mkw0NzYgMzcyLjJMNDczLjIgMzc2TDQ3MiAzNzcuNkw0NzAuMyAzODBMNDY4IDM4My41TDQ2Ny43IDM4NEw0NjUuMiAzODhMNDY0IDM5MC4xTDQ2Mi45IDM5Mkw0NjAuNCAzOTZMNDYwIDM5Ni42TDQ1Ny43IDQwMEw0NTYgNDAyLjJMNDU0LjUgNDA0TDQ1MiA0MDYuNUw0NTAuNCA0MDhMNDQ4IDQwOS45TDQ0NC44IDQxMkw0NDQgNDEyLjVMNDQwIDQxNC42TDQzNi41IDQxNkw0MzYgNDE2LjJMNDMyIDQxNy42TDQyOCA0MTguNkw0MjQgNDE5LjNMNDIwIDQxOS43TDQxNiA0MTkuN0w0MTIgNDE5LjJMNDA4IDQxOC4xTDQwNCA0MTYuM0w0MDMuNiA0MTZMNDAwIDQxNC4xTDM5Ni43IDQxMkwzOTYgNDExLjZMMzkyIDQwOS4zTDM4OS42IDQwOEwzODggNDA3LjJMMzg0IDQwNS41TDM4MCA0MDQuMkwzNzguNyA0MDRMMzc2IDQwMy42TDM3MiA0MDMuOEwzNzEuMiA0MDRMMzY4IDQwNS40TDM2NS4yIDQwOEwzNjQgNDA5LjVMMzYyLjggNDEyTDM2MS4zIDQxNkwzNjAuMyA0MjBMMzYwIDQyMS40TDM1OS42IDQyNEwzNTkgNDI4TDM1OC42IDQzMkwzNTguMyA0MzZMMzU4LjEgNDQwTDM1OC4xIDQ0NEwzNTguNiA0NDhMMzU5LjcgNDUyTDM2MCA0NTIuN0wzNjIuMSA0NTZMMzY0IDQ1OEwzNjYuNiA0NjBMMzY4IDQ2MC44TDM3MiA0NjIuNkwzNzYgNDYzLjhMMzc3LjEgNDY0TDM4MCA0NjQuNUwzODQgNDY0LjlMMzg4IDQ2NS4yTDM5MiA0NjUuNEwzOTYgNDY1LjdMNDAwIDQ2Ni4xTDQwNCA0NjYuOEw0MDggNDY3LjdMNDA5LjMgNDY4TDQxMiA0NjguNkw0MTYgNDY5LjVMNDIwIDQ3MC40TDQyNCA0NzEuMkw0MjggNDcxLjhMNDI5LjkgNDcyTDQzMiA0NzIuMkw0MzYgNDcyLjNMNDQwIDQ3Mi4zTDQ0NCA0NzJMNDQ0LjIgNDcyTDQ0OCA0NzEuNkw0NTIgNDcxLjJMNDU2IDQ3MC44TDQ2MCA0NzAuNkw0NjQgNDcwLjdMNDY4IDQ3MS4zTDQ3MC41IDQ3Mkw0NzIgNDcyLjRMNDc2IDQ3NC40TDQ3OC4zIDQ3Nkw0ODAgNDc3LjNMNDgyLjggNDgwTDQ4NCA0ODEuMkw0ODYuNSA0ODRMNDg4IDQ4NS42TDQ5MC4zIDQ4OEw0OTIgNDg5LjZMNDk1IDQ5Mkw0OTYgNDkyLjdMNTAwIDQ5NC42TDUwNCA0OTUuOEw1MDYgNDk2TDUwOCA0OTYuMkw1MTIgNDk2LjFMNTEzLjMgNDk2TDUxNiA0OTUuN0w1MjAgNDk1LjFMNTI0IDQ5NC40TDUyOCA0OTMuN0w1MzIgNDkzTDUzNiA0OTIuNEw1MzguNSA0OTJMNTQwIDQ5MS44TDU0NCA0OTEuMkw1NDggNDkwLjVMNTUyIDQ4OS43TDU1NiA0ODguN0w1NTguNiA0ODhMNTYwIDQ4Ny42TDU2NCA0ODYuMkw1NjggNDg0LjZMNTY5LjQgNDg0TDU3MiA0ODIuN0w1NzYgNDgwLjdMNTc3LjIgNDgwTDU4MCA0NzguNEw1ODMuOSA0NzZMNTg0IDQ3Nkw1ODggNDczLjRMNTkwLjMgNDcyTDU5MiA0NzAuOEw1OTYgNDY4LjFMNTk2LjEgNDY4TDYwMCA0NjUuMUw2MDEuNCA0NjRMNjA0IDQ2MS44TDYwNS44IDQ2MEw2MDggNDU3LjdMNjA5LjUgNDU2TDYxMiA0NTIuN0w2MTIuNSA0NTJMNjE1IDQ0OEw2MTYgNDQ2LjRMNjE3LjMgNDQ0TDYxOS4zIDQ0MEw2MjAgNDM4LjZMNjIxLjIgNDM2TDYyMi45IDQzMkw2MjQgNDI5LjNMNjI0LjUgNDI4TDYyNiA0MjRMNjI3LjQgNDIwTDYyOCA0MTguMUw2MjguNyA0MTZMNjI5LjkgNDEyTDYzMS4xIDQwOEw2MzIgNDA0LjdMNjMyLjIgNDA0TDYzMy4zIDQwMEw2MzQuNCAzOTZMNjM1LjQgMzkyTDYzNiAzODkuOEw2MzYuNSAzODhMNjM3LjUgMzg0TDYzOC41IDM4MEw2MzkuNCAzNzZMNjQwIDM3Mi45TDY0MC4yIDM3Mkw2NDAuOSAzNjhMNjQxLjQgMzY0TDY0MS43IDM2MEw2NDEuOCAzNTZMNjQxLjYgMzUyTDY0MS4yIDM0OEw2NDAuNSAzNDRMNjQwIDM0MS43TDYzOS42IDM0MEw2MzguNSAzMzZMNjM3LjQgMzMyTDYzNi40IDMyOEw2MzYgMzI1LjVMNjM1LjggMzI0TDYzNiAzMjBMNjM2IDMxOS45TDYzOC4zIDMxNkw2NDAgMzE0LjhMNjQ0IDMxMy43TDY0OCAzMTMuNkw2NTIgMzEzLjdMNjU2IDMxMy44TDY2MCAzMTMuNkw2NjQgMzEzTDY2Ny41IDMxMkw2NjggMzExLjlMNjcyIDMxMC4yTDY3NS44IDMwOEw2NzYgMzA3LjlMNjgwIDMwNUw2ODEuMSAzMDRMNjg0IDMwMS42TDY4NS43IDMwMEw2ODggMjk3LjlMNjg5LjkgMjk2TDY5MiAyOTRMNjk0IDI5Mkw2OTYgMjkwTDY5OCAyODhMNzAwIDI4Ni4xTDcwMi4xIDI4NEw3MDQgMjgyLjJMNzA2LjMgMjgwTDcwOCAyNzguNEw3MTAuNiAyNzZMNzEyIDI3NC42TDcxNC44IDI3Mkw3MTYgMjcwLjhMNzE4LjkgMjY4TDcyMCAyNjYuOEw3MjIuOCAyNjRMNzI0IDI2Mi42TDcyNi40IDI2MEw3MjggMjU4LjFMNzI5LjcgMjU2TDczMiAyNTIuNkw3MzIuNCAyNTJMNzM0LjIgMjQ4TDczNS4yIDI0NEw3MzUuMSAyNDBMNzMzLjcgMjM2TDczMiAyMzMuNkw3MzAuNyAyMzJMNzI4IDIyOS45TDcyNC41IDIyOEw3MjQgMjI3LjhMNzIwIDIyNi42TDcxNiAyMjZMNzEyIDIyNS44TDcwOCAyMjZMNzA0IDIyNi40TDcwMCAyMjdMNjk2IDIyNy42TDY5NC4xIDIyOEw2OTIgMjI4LjRMNjg4IDIyOS4yTDY4NCAyMzAuMUw2ODAgMjMxTDY3NiAyMzEuOUw2NzUuNSAyMzJMNjcyIDIzMi45TDY2OCAyMzMuOUw2NjQgMjM1TDY2MC42IDIzNkw2NjAgMjM2LjJMNjU2IDIzNy41TDY1MiAyMzguOUw2NDguNiAyNDBMNjQ4IDI0MC4zTDY0NCAyNDEuOEw2NDAgMjQzLjRMNjM4LjUgMjQ0TDYzNiAyNDUuM0w2MzIgMjQ3LjNMNjMwLjggMjQ4TDYyOCAyNTAuMkw2MjUuOCAyNTJMNjI0IDI1NC43TDYyMy4yIDI1Nkw2MjEuOCAyNjBMNjIxIDI2NEw2MjAuNiAyNjhMNjIwLjIgMjcyTDYyMCAyNzMuOEw2MTkuOCAyNzZMNjE5LjEgMjgwTDYxOC4xIDI4NEw2MTYuMyAyODhMNjE2IDI4OC41TDYxMiAyOTJMNjExLjkgMjkyTDYwOCAyOTMuNEw2MDQgMjk0LjJMNjAwIDI5NC44TDU5NiAyOTUuMUw1OTIgMjk1LjNMNTg4IDI5NS40TDU4NCAyOTUuNEw1ODAgMjk1LjJMNTc2IDI5NS4xTDU3MiAyOTUuMUw1NjggMjk1LjNMNTY0IDI5Nkw1NjMuOSAyOTZMNTYwIDI5N0w1NTYgMjk4LjRMNTUyLjUgMzAwTDU1MiAzMDAuMkw1NDggMzAyLjNMNTQ0LjkgMzA0TDU0NCAzMDQuNUw1NDAgMzA2LjVMNTM2LjggMzA4TDUzNiAzMDguNEw1MzIgMzA5LjhMNTI4IDMxMC45TDUyNCAzMTEuNUw1MjAgMzExLjVMNTE2IDMxMC42TDUxMi4yIDMwOEw1MTIgMzA3LjhMNTEwLjEgMzA0TDUwOS4zIDMwMEw1MDkuMiAyOTZMNTA5LjQgMjkyTDUxMCAyODhMNTEwLjkgMjg0TDUxMiAyODAuMkw1MTIuMSAyODBMNTEzLjUgMjc2TDUxNS4yIDI3Mkw1MTYgMjcwLjNMNTE3LjIgMjY4TDUxOS41IDI2NEw1MjAgMjYzLjJMNTIyLjMgMjYwTDUyNCAyNTcuOEw1MjUuNyAyNTZMNTI4IDI1My42TDUyOS45IDI1Mkw1MzIgMjUwLjJMNTM0LjkgMjQ4TDUzNiAyNDcuMkw1NDAgMjQ0LjJMNTQwLjIgMjQ0TDU0NCAyNDAuNkw1NDQuNyAyNDBMNTQ3LjMgMjM2TDU0OCAyMzMuNUw1NDguNCAyMzJMNTQ4LjEgMjI4TDU0OCAyMjcuOEw1NDYuOCAyMjRMNTQ0LjcgMjIwTDU0NCAyMTkuMUw1NDEuOCAyMTZMNTQwIDIxNC4xTDUzOC4xIDIxMkw1MzYgMjEwLjNMNTMzLjIgMjA4TDUzMiAyMDcuMkw1MjggMjA0LjdMNTI2LjggMjA0TDUyNCAyMDIuNkw1MjAgMjAwLjhMNTE4LjMgMjAwTDUxNiAxOTkuMUw1MTIgMTk3LjZMNTA4IDE5Ni4xTDUwNy42IDE5Nkw1MDQgMTk0LjhMNTAwIDE5My40TDQ5Ni4xIDE5Mkw0OTYgMTkyTDQ5MiAxOTAuNUw0ODggMTg4LjlMNDg1LjkgMTg4TDQ4NCAxODcuMkw0ODAgMTg1LjRMNDc3LjEgMTg0TDQ3NiAxODMuNUw0NzIgMTgxLjdMNDY4IDE4MC4xTDQ2Ny44IDE4MEw0NjQgMTc4LjdMNDYwIDE3Ny40TDQ1NiAxNzYuM0w0NTQuNyAxNzZMNDUyIDE3NS40TDQ0OCAxNzQuNkw0NDQgMTczLjhMNDQwIDE3My4xTDQzNiAxNzIuNEw0MzMuOCAxNzJMNDMyIDE3MS43TDQyOCAxNzEuMUw0MjQgMTcwLjVMNDIwIDE2OS44TDQxNiAxNjguOEw0MTMuNiAxNjhMNDEyIDE2Ny4yTDQwOC4yIDE2NEw0MDggMTYzLjdMNDA2LjQgMTYwTDQwNS42IDE1Nkw0MDUuMyAxNTJMNDA1LjEgMTQ4TDQwNC44IDE0NEw0MDQuNCAxNDBMNDA0IDEzNy4xTDQwMy45IDEzNkw0MDMuMSAxMzJMNDAyIDEyOEw0MDAuNSAxMjRMNDAwIDEyMi45TDM5OC42IDEyMEwzOTYgMTE2LjFMMzk1LjkgMTE2TDM5Mi40IDExMkwzOTIgMTExLjZMMzg4IDEwOC4xTDM4Ny45IDEwOEwzODQgMTA1LjNMMzgyIDEwNEwzODAgMTAyLjhMMzc2IDEwMC42TDM3NC43IDEwMEwzNzIgOTguN0wzNjggOTdMMzY1LjMgOTZMMzY0IDk1LjVMMzYwIDk0LjFMMzU2IDkzTDM1Mi4yIDkyTDM1MiA5MkwzNDggOTEuMUwzNDQgOTAuNUwzNDAgOTAuMUwzMzYgODkuOEwzMzIgODkuOEwzMjggODkuOEwzMjQgOTBMMzIwIDkwLjJMMzE2IDkwLjRMMzEyIDkwLjZMMzA4IDkwLjlMMzA0IDkxLjJMMzAwIDkxLjVMMjk2IDkxLjhMMjkzLjEgOTJMMjkyIDkyLjFMMjg4IDkyLjNMMjg0IDkyLjVMMjgwIDkyLjVMMjc2IDkyLjRMMjcyIDkyLjJMMjcwLjQgOTJMMjY4IDkxLjhMMjY0IDkxLjNMMjYwIDkwLjlMMjU2IDkwLjRMMjUyIDg5LjlMMjQ4IDg5LjRMMjQ0IDg5TDI0MCA4OC43TDIzNiA4OC4zTDIzMiA4OEwyMzEuNyA4OEwyMjggODcuN0wyMjQgODcuMkwyMjAgODYuNUwyMTYgODUuNEwyMTIuOCA4NEwyMTIgODMuNkwyMDggODAuN0wyMDcuNCA4MEwyMDQgNzZMMjA0IDc2TDIwMS40IDcyTDIwMCA2OS43TDE5OS4xIDY4TDE5Ni44IDY0TDE5NiA2Mi44TDE5NC4zIDYwTDE5MiA1Ni41TDE5MS42IDU2TDE4OC41IDUyTDE4OCA1MS40TDE4NC44IDQ4TDE4NCA0Ny4yTDE4MC4zIDQ0TDE4MCA0My44TDE3NiA0MC45TDE3NC42IDQwTDE3MiAzOC40TDE2OCAzNi4yTDE2Ny43IDM2TDE2NCAzNC4xTDE2MCAzMi4xTDE1OS43IDMyTDE1NiAzMC4yTDE1MiAyOC4yTDE1MS42IDI4TDE0OCAyNkwxNDQuNiAyNEwxNDQgMjMuNkwxNDAgMjAuNkwxMzkuMyAyMEwxMzYgMTYuM0wxMzUuOCAxNkwxMzMuNCAxMkwxMzIgOC43TDEzMS43IDhMMTMwLjYgNEwxMjkuNyAwTTQwMS4zIDBMNDA0IDMuOEw0MDQuMiA0TDQwNy45IDhMNDA4IDguMUw0MTIgMTEuM0w0MTMuMyAxMkw0MTYgMTMuNEw0MjAgMTQuNUw0MjQgMTQuNUw0MjggMTMuOEw0MzIgMTIuNkw0MzMuNiAxMkw0MzYgMTEuMUw0NDAgOS42TDQ0NCA4LjJMNDQ0LjUgOEw0NDggNi45TDQ1MiA1LjdMNDU2IDQuN0w0NTkuNiA0TDQ2MCAzLjlMNDY0IDMuMkw0NjggMi42TDQ3MiAyLjFMNDc2IDEuNkw0ODAgMS4xTDQ4NCAwLjVMNDg2LjQgME03ODkuOSAwTDc5MiAzLjVMNzkyLjMgNEw3OTUuMSA4TDc5NiA5LjNMNzk4LjIgMTJMODAwIDE0LjFMODAxLjggMTZMODA0IDE4LjFMODA2LjQgMjBMODA4IDIxLjJMODEyIDIzLjhMODEyLjQgMjRMODE2IDI1LjhMODIwIDI3LjRMODIyIDI4TDgyNCAyOC42TDgyOCAyOS42TDgzMiAzMC4yTDgzNiAzMC40TDg0MCAzMC4yTDg0NCAyOS41TDg0OCAyOEw4NDggMjhMODUyIDI1LjVMODUzLjYgMjRMODU2IDIxLjZMODU3LjMgMjBMODYwIDE2LjVMODYwLjQgMTZMODYzLjEgMTJMODY0IDEwLjZMODY1LjggOEw4NjggNC45TDg2OC43IDRMODcyIDAuMkw4NzIuMiAwTTI4Ni4xIDU1NkwyODggNTU1LjNMMjkyIDU1My45TDI5NiA1NTIuOEwzMDAgNTUyLjFMMzA0IDU1MkwzMDggNTUyLjhMMzEyIDU1NUwzMTMgNTU2IiBmaWxsPSJub25lIiBzdHJva2U9IiNmZmZmZmYiIHN0cm9rZS13aWR0aD0iMS4xIiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiIHN0cm9rZS1vcGFjaXR5PSIxIi8+PHBhdGggZD0iTTEyIDBMMTIgNEwxMiA0LjJMMTIuMSA4TDEyLjMgMTJMMTIuNiAxNkwxMyAyMEwxMy41IDI0TDE0LjIgMjhMMTUgMzJMMTYgMzUuOUwxNiAzNkwxNy40IDQwTDE5IDQ0TDIwIDQ2LjFMMjEgNDhMMjMuMiA1MkwyNCA1My4zTDI1LjggNTZMMjggNTkuMUwyOC43IDYwTDMyIDY0TDMyIDY0LjFMMzUuNiA2OEwzNiA2OC40TDM5LjcgNzJMNDAgNzIuMkw0NCA3NS43TDQ0LjQgNzZMNDggNzguOUw0OS40IDgwTDUyIDgyTDU0LjYgODRMNTYgODVMNTkuOSA4OEw2MCA4OC4xTDY0IDkxLjJMNjUgOTJMNjggOTQuNEw3MC4xIDk2TDcyIDk3LjZMNzUgMTAwTDc2IDEwMC44TDc5LjkgMTA0TDgwIDEwNC4xTDg0IDEwNy4zTDg0LjggMTA4TDg4IDExMC4zTDkwLjMgMTEyTDkyIDExMy4xTDk2IDExNS41TDk2LjggMTE2TDEwMCAxMTcuN0wxMDQgMTE5LjdMMTA0LjUgMTIwTDEwOCAxMjEuNkwxMTIgMTIzLjRMMTEzLjUgMTI0TDExNiAxMjVMMTIwIDEyNi43TDEyMy40IDEyOEwxMjQgMTI4LjJMMTI4IDEyOS44TDEzMiAxMzEuNEwxMzMuNiAxMzJMMTM2IDEzM0wxNDAgMTM0LjZMMTQzLjIgMTM2TDE0NCAxMzYuNEwxNDggMTM4LjJMMTUxLjggMTQwTDE1MiAxNDAuMUwxNTYgMTQyLjJMMTU5LjQgMTQ0TDE2MCAxNDQuM0wxNjQgMTQ2LjZMMTY2LjYgMTQ4TDE2OCAxNDguOEwxNzIgMTUxLjFMMTczLjcgMTUyTDE3NiAxNTMuM0wxODAgMTU1LjRMMTgxLjIgMTU2TDE4NCAxNTcuNUwxODggMTU5LjVMMTg5IDE2MEwxOTIgMTYxLjZMMTk2IDE2My44TDE5Ni4yIDE2NEwyMDAgMTY2LjZMMjAxLjggMTY4TDIwNCAxNzBMMjA1LjkgMTcyTDIwOCAxNzQuNUwyMDkuMSAxNzZMMjExLjUgMTgwTDIxMiAxODEuMUwyMTMuMyAxODRMMjE0LjggMTg4TDIxNiAxOTEuN0wyMTYuMSAxOTJMMjE3LjIgMTk2TDIxOC40IDIwMEwyMTkuOCAyMDRMMjIwIDIwNC40TDIyMS4zIDIwOEwyMjMuMSAyMTJMMjI0IDIxMy44TDIyNS4xIDIxNkwyMjcuNCAyMjBMMjI4IDIyMC45TDIzMCAyMjRMMjMyIDIyNi42TDIzMy4xIDIyOEwyMzYgMjMxLjNMMjM2LjYgMjMyTDI0MCAyMzUuM0wyNDAuOCAyMzZMMjQ0IDIzOC43TDI0NS43IDI0MEwyNDggMjQxLjZMMjUxLjYgMjQ0TDI1MiAyNDQuMkwyNTYgMjQ2LjVMMjU4LjcgMjQ4TDI2MCAyNDguNkwyNjQgMjUwLjZMMjY2LjkgMjUyTDI2OCAyNTIuNUwyNzIgMjU0LjNMMjc1LjkgMjU2TDI3NiAyNTYuMUwyODAgMjU3LjhMMjg0IDI1OS43TDI4NC43IDI2MEwyODggMjYxLjZMMjkyIDI2My43TDI5Mi42IDI2NEwyOTYgMjY2TDI5OS4zIDI2OEwzMDAgMjY4LjVMMzA0IDI3MS4yTDMwNS4xIDI3MkwzMDggMjc0LjJMMzEwLjUgMjc2TDMxMiAyNzcuMkwzMTUuNyAyODBMMzE2IDI4MC4yTDMyMCAyODNMMzIxLjYgMjg0TDMyNCAyODUuNUwzMjggMjg3LjdMMzI4LjYgMjg4TDMzMiAyODkuNkwzMzYgMjkxLjJMMzM4LjQgMjkyTDM0MCAyOTIuNkwzNDQgMjkzLjlMMzQ4IDI5NS4xTDM1MC44IDI5NkwzNTIgMjk2LjRMMzU2IDI5Ny45TDM2MCAyOTkuN0wzNjAuNiAzMDBMMzY0IDMwMS45TDM2Ny40IDMwNEwzNjggMzA0LjRMMzcyIDMwNy41TDM3Mi43IDMwOEwzNzYgMzEwLjhMMzc3LjQgMzEyTDM4MCAzMTQuMkwzODIuNSAzMTZMMzg0IDMxNy4yTDM4OCAzMTkuNUwzODkuMyAzMjBMMzkyIDMyMUwzOTYgMzIxLjdMNDAwIDMyMS42TDQwNCAzMjAuOEw0MDYuMiAzMjBMNDA4IDMxOS4yTDQxMiAzMTYuNUw0MTIuNyAzMTZMNDE2IDMxMi42TDQxNi42IDMxMkw0MTkuNyAzMDhMNDIwIDMwNy41TDQyMy4xIDMwNEw0MjQgMzAzTDQyOCAzMDAuN0w0MzIgMzAwLjhMNDM2IDMwMi43TDQzNy40IDMwNEw0NDAgMzA2LjNMNDQxLjQgMzA4TDQ0NCAzMTAuOEw0NDQuOSAzMTJMNDQ4IDMxNS40TDQ0OC41IDMxNkw0NTIgMzE5LjZMNDUyLjQgMzIwTDQ1NiAzMjMuNkw0NTYuNCAzMjRMNDYwIDMyNy42TDQ2MC40IDMyOEw0NjMuOCAzMzJMNDY0IDMzMi4zTDQ2Ni40IDMzNkw0NjcuOSAzNDBMNDY4IDM0MC42TDQ2OC40IDM0NEw0NjggMzQ3LjFMNDY3LjkgMzQ4TDQ2Ni42IDM1Mkw0NjQuNyAzNTZMNDY0IDM1Ny4zTDQ2Mi40IDM2MEw0NjAgMzYzLjZMNDU5LjcgMzY0TDQ1NyAzNjhMNDU2IDM2OS40TDQ1NC4zIDM3Mkw0NTIgMzc1LjVMNDUxLjcgMzc2TDQ0OS4zIDM4MEw0NDggMzgyLjFMNDQ2LjggMzg0TDQ0NC4yIDM4OEw0NDQgMzg4LjJMNDQxIDM5Mkw0NDAgMzkzLjFMNDM2LjggMzk2TDQzNiAzOTYuNkw0MzIgMzk5TDQyOS43IDQwMEw0MjggNDAwLjZMNDI0IDQwMS41TDQyMCA0MDEuN0w0MTYgNDAxLjNMNDEyIDQwMC40TDQxMC44IDQwMEw0MDggMzk5LjFMNDA0IDM5Ny40TDQwMC45IDM5Nkw0MDAgMzk1LjZMMzk2IDM5My42TDM5Mi44IDM5MkwzOTIgMzkxLjZMMzg4IDM4OS42TDM4NC41IDM4OEwzODQgMzg3LjhMMzgwIDM4Ni4xTDM3NiAzODQuN0wzNzIuOSAzODRMMzcyIDM4My44TDM2OCAzODMuNEwzNjQgMzgzLjdMMzYzLjIgMzg0TDM2MCAzODUuMUwzNTYgMzg3LjhMMzU1LjggMzg4TDM1Mi41IDM5MkwzNTIgMzkyLjhMMzUwLjUgMzk2TDM0OSA0MDBMMzQ4IDQwMy41TDM0Ny45IDQwNEwzNDcuMSA0MDhMMzQ2LjUgNDEyTDM0NiA0MTZMMzQ1LjUgNDIwTDM0NSA0MjRMMzQ0LjQgNDI4TDM0NCA0MzAuNUwzNDMuOCA0MzJMMzQzLjEgNDM2TDM0Mi4zIDQ0MEwzNDEuNyA0NDRMMzQxLjIgNDQ4TDM0MC45IDQ1MkwzNDEgNDU2TDM0MS42IDQ2MEwzNDIuNyA0NjRMMzQ0IDQ2Ni45TDM0NC42IDQ2OEwzNDggNDcyTDM0OCA0NzJMMzUyIDQ3NC44TDM1NC4zIDQ3NkwzNTYgNDc2LjdMMzYwIDQ3OC4xTDM2NCA0NzkuMUwzNjggNDc5LjlMMzY4LjUgNDgwTDM3MiA0ODAuNkwzNzYgNDgxLjFMMzgwIDQ4MS42TDM4NCA0ODJMMzg4IDQ4Mi41TDM5MiA0ODNMMzk2IDQ4My41TDM5OSA0ODRMNDAwIDQ4NC4yTDQwNCA0ODQuOEw0MDggNDg1LjVMNDEyIDQ4Ni4zTDQxNiA0ODdMNDIwIDQ4Ny43TDQyMiA0ODhMNDI0IDQ4OC4zTDQyOCA0ODguOUw0MzIgNDg5LjRMNDM2IDQ4OS44TDQ0MCA0OTAuMkw0NDQgNDkwLjdMNDQ4IDQ5MS4xTDQ1MiA0OTEuN0w0NTMuOCA0OTJMNDU2IDQ5Mi40TDQ2MCA0OTMuNEw0NjQgNDk0LjlMNDY2LjEgNDk2TDQ2OCA0OTdMNDcyIDQ5OS43TDQ3Mi40IDUwMEw0NzYgNTAyLjVMNDc4LjEgNTA0TDQ4MCA1MDUuMkw0ODQgNTA3LjRMNDg1LjQgNTA4TDQ4OCA1MDlMNDkyIDUxMC4xTDQ5NiA1MTAuOEw1MDAgNTExTDUwNCA1MTAuOUw1MDggNTEwLjVMNTEyIDUwOS44TDUxNiA1MDguOUw1MTkuNSA1MDhMNTIwIDUwNy45TDUyNCA1MDYuOEw1MjggNTA1LjhMNTMyIDUwNC44TDUzNS45IDUwNEw1MzYgNTA0TDU0MCA1MDMuMkw1NDQgNTAyLjZMNTQ4IDUwMS45TDU1MiA1MDEuM0w1NTYgNTAwLjZMNTU5LjUgNTAwTDU2MCA0OTkuOUw1NjQgNDk5LjFMNTY4IDQ5OC4xTDU3MiA0OTcuMUw1NzYgNDk2TDU3NiA0OTZMNTgwIDQ5NC44TDU4NCA0OTMuN0w1ODggNDkyLjdMNTkxLjggNDkyTDU5MiA0OTJMNTk2IDQ5MS41TDYwMCA0OTEuNUw2MDQgNDkxLjlMNjA0LjcgNDkyTDYwOCA0OTIuN0w2MTIgNDkzLjhMNjE2IDQ5NS4zTDYxNy44IDQ5Nkw2MjAgNDk2LjlMNjI0IDQ5OC4zTDYyOCA0OTkuMkw2MzIgNDk5LjRMNjM2IDQ5Ny44TDYzNy43IDQ5Nkw2MzkuMiA0OTJMNjM5LjIgNDg4TDYzOC41IDQ4NEw2MzcuNCA0ODBMNjM2LjIgNDc2TDYzNiA0NzUuMkw2MzUgNDcyTDYzNC4xIDQ2OEw2MzMuNCA0NjRMNjMyLjkgNDYwTDYzMi44IDQ1Nkw2MzIuOSA0NTJMNjMzLjIgNDQ4TDYzMy43IDQ0NEw2MzQuMyA0NDBMNjM1IDQzNkw2MzUuOSA0MzJMNjM2IDQzMS40TDYzNi43IDQyOEw2MzcuNiA0MjRMNjM4LjYgNDIwTDYzOS42IDQxNkw2NDAgNDE0LjVMNjQwLjYgNDEyTDY0MS43IDQwOEw2NDIuOSA0MDRMNjQ0IDQwMC40TDY0NC4xIDQwMEw2NDUuNSAzOTZMNjQ2LjkgMzkyTDY0OCAzODlMNjQ4LjQgMzg4TDY1MCAzODRMNjUxLjYgMzgwTDY1MiAzNzkuMUw2NTMuNCAzNzZMNjU1LjIgMzcyTDY1NiAzNzAuMkw2NTcuMSAzNjhMNjU5IDM2NEw2NjAgMzYyTDY2MS4xIDM2MEw2NjMuMiAzNTZMNjY0IDM1NC42TDY2NS41IDM1Mkw2NjggMzQ4LjFMNjY4IDM0OEw2NzAuOCAzNDRMNjcyIDM0Mi40TDY3My44IDM0MEw2NzYgMzM3LjRMNjc3LjEgMzM2TDY4MCAzMzIuN0w2ODAuNSAzMzJMNjg0IDMyOEw2ODQgMzI4TDY4Ny41IDMyNEw2ODggMzIzLjRMNjkxIDMyMEw2OTIgMzE4LjlMNjk0LjUgMzE2TDY5NiAzMTQuM0w2OTguMSAzMTJMNzAwIDMwOS44TDcwMS42IDMwOEw3MDQgMzA1LjNMNzA1LjIgMzA0TDcwOCAzMDAuOUw3MDguOSAzMDBMNzEyIDI5Ni43TDcxMi43IDI5Nkw3MTYgMjkyLjdMNzE2LjggMjkyTDcyMCAyODlMNzIxLjEgMjg4TDcyNCAyODUuNEw3MjUuNSAyODRMNzI4IDI4MS44TDczMCAyODBMNzMyIDI3OC4yTDczNC42IDI3Nkw3MzYgMjc0LjhMNzM5LjMgMjcyTDc0MCAyNzEuNEw3NDQgMjY4LjJMNzQ0LjMgMjY4TDc0OCAyNjQuOUw3NDkuMiAyNjRMNzUyIDI2MS40TDc1My42IDI2MEw3NTYgMjU3LjNMNzU3LjEgMjU2TDc1OS42IDI1Mkw3NjAgMjUxLjFMNzYxLjEgMjQ4TDc2MS42IDI0NEw3NjEuMyAyNDBMNzYwLjIgMjM2TDc2MCAyMzUuNkw3NTguNSAyMzJMNzU2LjMgMjI4TDc1NiAyMjcuNkw3NTMuNSAyMjRMNzUyIDIyMi4yTDc1MCAyMjBMNzQ4IDIxOC4xTDc0NS41IDIxNkw3NDQgMjE0LjlMNzQwIDIxMi40TDczOS4yIDIxMkw3MzYgMjEwLjVMNzMyIDIwOS4xTDcyOCAyMDguMUw3MjcuMSAyMDhMNzI0IDIwNy41TDcyMCAyMDcuMkw3MTYgMjA3LjJMNzEyIDIwNy41TDcwOCAyMDcuOUw3MDcuNiAyMDhMNzA0IDIwOC42TDcwMCAyMDkuNEw2OTYgMjEwLjRMNjkyIDIxMS41TDY5MC4yIDIxMkw2ODggMjEyLjZMNjg0IDIxMy42TDY4MCAyMTQuNkw2NzYgMjE1LjVMNjczLjYgMjE2TDY3MiAyMTYuM0w2NjggMjE3TDY2NCAyMTcuNUw2NjAgMjE4TDY1NiAyMTguM0w2NTIgMjE4LjRMNjQ4IDIxOC4yTDY0NCAyMTcuOEw2NDAgMjE3TDYzNi41IDIxNkw2MzYgMjE1LjhMNjMyIDIxNC4yTDYyOCAyMTIuNUw2MjYuOSAyMTJMNjI0IDIxMC43TDYyMCAyMDkuMkw2MTYgMjA4LjFMNjE1LjIgMjA4TDYxMiAyMDcuNEw2MDggMjA3TDYwNCAyMDdMNjAwIDIwNy4xTDU5NiAyMDcuNEw1OTIgMjA3LjhMNTg5LjUgMjA4TDU4OCAyMDguMUw1ODQgMjA4LjNMNTgwIDIwOC4yTDU3Ny42IDIwOEw1NzYgMjA3LjhMNTcyIDIwNy4xTDU2OCAyMDUuOUw1NjQgMjA0LjRMNTYzLjIgMjA0TDU2MCAyMDIuNUw1NTYgMjAwLjVMNTU1LjEgMjAwTDU1MiAxOTguNEw1NDggMTk2LjRMNTQ3LjMgMTk2TDU0NCAxOTQuNEw1NDAgMTkyLjZMNTM4LjYgMTkyTDUzNiAxOTAuOUw1MzIgMTg5LjNMNTI4LjggMTg4TDUyOCAxODcuN0w1MjQgMTg2LjFMNTIwIDE4NC41TDUxOC44IDE4NEw1MTYgMTgyLjlMNTEyIDE4MS4yTDUwOS4zIDE4MEw1MDggMTc5LjRMNTA0IDE3Ny40TDUwMS4yIDE3Nkw1MDAgMTc1LjNMNDk2IDE3M0w0OTQuMiAxNzJMNDkyIDE3MC42TDQ4OCAxNjguMUw0ODcuOCAxNjhMNDg0IDE2NS44TDQ4MC41IDE2NEw0ODAgMTYzLjdMNDc2IDE2Mi4xTDQ3MiAxNjAuOEw0NjguOCAxNjBMNDY4IDE1OS44TDQ2NCAxNTkuMUw0NjAgMTU4LjRMNDU2IDE1Ny44TDQ1MiAxNTcuMUw0NDggMTU2LjNMNDQ3IDE1Nkw0NDQgMTU1LjJMNDQwIDE1NEw0MzYgMTUyLjNMNDM1LjMgMTUyTDQzMiAxNTAuMUw0MjkuMiAxNDhMNDI4IDE0Ni45TDQyNS40IDE0NEw0MjQgMTQyTDQyMi43IDE0MEw0MjAuNiAxMzZMNDIwIDEzNC44TDQxOC44IDEzMkw0MTcuMSAxMjhMNDE2IDEyNS40TDQxNS40IDEyNEw0MTMuNyAxMjBMNDEyIDExNi40TDQxMS44IDExNkw0MDkuNSAxMTJMNDA4IDEwOS42TDQwNi45IDEwOEw0MDQgMTA0LjVMNDAzLjUgMTA0TDQwMCAxMDAuNkwzOTkuMiAxMDBMMzk2IDk3LjZMMzkzLjUgOTZMMzkyIDk1LjFMMzg4IDkyLjlMMzg2LjMgOTJMMzg0IDkwLjlMMzgwIDg5TDM3Ny42IDg4TDM3NiA4Ny4zTDM3MiA4NS42TDM2OC4xIDg0TDM2OCA4My45TDM2NCA4Mi4zTDM2MCA4MC43TDM1OC4xIDgwTDM1NiA3OS4xTDM1MiA3Ny43TDM0OCA3Ni40TDM0Ni41IDc2TDM0NCA3NS4zTDM0MCA3NC40TDMzNiA3My44TDMzMiA3My41TDMyOCA3My40TDMyNCA3My40TDMyMCA3My42TDMxNiA3My44TDMxMiA3NC4xTDMwOCA3NC40TDMwNCA3NC45TDMwMCA3NS4zTDI5NiA3NS45TDI5NC45IDc2TDI5MiA3Ni40TDI4OCA3Ni45TDI4NCA3Ny40TDI4MCA3Ny44TDI3NiA3OC4xTDI3MiA3OC4zTDI2OCA3OC4zTDI2NCA3OC4xTDI2MCA3Ny44TDI1NiA3Ny41TDI1MiA3N0wyNDggNzYuNEwyNDYgNzZMMjQ0IDc1LjdMMjQwIDc0LjhMMjM2IDczLjhMMjMyIDcyLjZMMjMwLjQgNzJMMjI4IDcxLjFMMjI0IDY5LjJMMjIxLjkgNjhMMjIwIDY2LjhMMjE2LjQgNjRMMjE2IDYzLjdMMjEyLjMgNjBMMjEyIDU5LjdMMjA4LjkgNTZMMjA4IDU0LjhMMjA1LjkgNTJMMjA0IDQ5LjNMMjAzIDQ4TDIwMC4xIDQ0TDIwMCA0My44TDE5Ny4xIDQwTDE5NiAzOC42TDE5My43IDM2TDE5MiAzNC4xTDE4OS45IDMyTDE4OCAzMC4yTDE4NS40IDI4TDE4NCAyNi44TDE4MC4xIDI0TDE4MCAyMy45TDE3NiAyMS4yTDE3NCAyMEwxNzIgMTguNkwxNjggMTYuMUwxNjcuOSAxNkwxNjQgMTMuMkwxNjIuNCAxMkwxNjAgOS45TDE1OCA4TDE1NiA1LjhMMTU0LjUgNEwxNTIgMC4zTDE1MS44IDBNMzg2IDBMMzg3LjQgNEwzODggNkwzODguNyA4TDM5MC4yIDEyTDM5MS42IDE2TDM5MiAxN0wzOTMuMiAyMEwzOTQuOSAyNEwzOTYgMjYuNkwzOTYuNyAyOEwzOTguOCAzMkw0MDAgMzQuMUw0MDEuMyAzNkw0MDQgMzkuNUw0MDQuNiA0MEw0MDggNDIuOUw0MTAuMSA0NEw0MTIgNDQuOUw0MTYgNDUuNkw0MjAgNDUuMUw0MjIuNSA0NEw0MjQgNDMuNEw0MjggNDAuNUw0MjguNSA0MEw0MzIgMzYuOEw0MzIuOCAzNkw0MzYgMzIuOUw0MzYuOSAzMkw0NDAgMjkuM0w0NDEuNiAyOEw0NDQgMjYuM0w0NDcuNiAyNEw0NDggMjMuOEw0NTIgMjEuOEw0NTYgMjAuNEw0NTcuMyAyMEw0NjAgMTkuM0w0NjQgMTguNEw0NjggMTcuN0w0NzIgMTcuMkw0NzYgMTYuOEw0ODAgMTYuNEw0ODMuMyAxNkw0ODQgMTUuOUw0ODggMTUuNEw0OTIgMTQuNkw0OTYgMTMuNkw1MDAgMTIuMkw1MDAuNCAxMkw1MDQgMTAuM0w1MDggOEw1MDggOEw1MTIgNS4yTDUxMy41IDRMNTE2IDEuOUw1MTguMSAwTTc3NS4zIDBMNzc2IDEuNkw3NzcuMiA0TDc3OS4xIDhMNzgwIDkuN0w3ODEuMiAxMkw3ODMuNSAxNkw3ODQgMTYuOEw3ODYgMjBMNzg4IDIzTDc4OC43IDI0TDc5MS44IDI4TDc5MiAyOC4zTDc5NS4yIDMyTDc5NiAzMi44TDc5OS4zIDM2TDgwMCAzNi43TDgwNCA0MEw4MDQgNDBMODA4IDQzLjFMODA5LjQgNDRMODEyIDQ1LjlMODE1LjEgNDhMODE2IDQ4LjdMODIwIDUxLjVMODIwLjggNTJMODI0IDU0LjVMODI1LjkgNTZMODI4IDU4LjJMODI5LjcgNjBMODMyIDYzLjdMODMyLjIgNjRMODMzLjggNjhMODM0LjcgNzJMODM1LjYgNzZMODM2IDc3LjdMODM2LjggODBMODM4LjkgODRMODQwIDg1LjNMODQ0IDg3LjVMODQ4IDg3LjFMODUyIDg0LjNMODUyLjIgODRMODU0LjggODBMODU2IDc3LjVMODU2LjUgNzZMODU3LjYgNzJMODU4LjYgNjhMODU5LjggNjRMODYwIDYzLjVMODYxIDYwTDg2Mi40IDU2TDg2NCA1Mi4zTDg2NC4xIDUyTDg2NS42IDQ4TDg2Ny4yIDQ0TDg2OCA0Mi4yTDg2OC44IDQwTDg3MC41IDM2TDg3MiAzMi44TDg3Mi4zIDMyTDg3NC40IDI4TDg3NiAyNS40TDg3Ni45IDI0TDg4MCAyMEw4ODAgMjBMODg0IDE2LjZMODg0LjkgMTZMODg4IDE0LjRMODkyIDEzLjNMODk2IDEyLjlMOTAwIDEzLjFMOTA0IDEzLjdNOTA0IDQyNS4zTDkwMi41IDQyNEw5MDAgNDIxLjdMODk4IDQyMEw4OTYgNDE4LjNMODkzLjQgNDE2TDg5MiA0MTQuN0w4ODkuMSA0MTJMODg4IDQxMC45TDg4NS4zIDQwOEw4ODQgNDA2LjNMODgyLjMgNDA0TDg4MC4yIDQwMEw4ODAgMzk5LjZMODc4LjggMzk2TDg3OC4yIDM5Mkw4NzguNCAzODhMODc5LjUgMzg0TDg4MCAzODIuOEw4ODEuMyAzODBMODg0IDM3Nkw4ODQgMzc2TDg4Ny4xIDM3Mkw4ODggMzcwLjhMODkwLjIgMzY4TDg5MiAzNjUuNUw4OTMuMSAzNjRMODk1LjUgMzYwTDg5NiAzNTlMODk3LjUgMzU2TDg5OS4xIDM1Mkw5MDAgMzQ5LjVMOTAwLjUgMzQ4TDkwMS45IDM0NEw5MDMuMyAzNDBMOTA0IDMzOC4yTTI1NiA1NTZMMjU2IDU1NkwyNjAgNTUzTDI2MS40IDU1MkwyNjQgNTUwLjNMMjY3LjggNTQ4TDI2OCA1NDcuOUwyNzIgNTQ1LjZMMjc0LjcgNTQ0TDI3NiA1NDMuMkwyODAgNTQwLjhMMjgxLjMgNTQwTDI4NCA1MzguMkwyODcuMiA1MzZMMjg4IDUzNS40TDI5MiA1MzIuNEwyOTIuNiA1MzJMMjk2IDUyOS4yTDI5Ny43IDUyOEwzMDAgNTI2LjJMMzAzLjQgNTI0TDMwNCA1MjMuNUwzMDggNTIxLjdMMzEyIDUyMUwzMTYgNTIxLjRMMzIwIDUyMi45TDMyMS43IDUyNEwzMjQgNTI1LjRMMzI3LjIgNTI4TDMyOCA1MjguNkwzMzEuMyA1MzJMMzMyIDUzMi44TDMzNC40IDUzNkwzMzYgNTM4LjdMMzM2LjcgNTQwTDMzOC4xIDU0NEwzMzguOSA1NDhMMzM5LjEgNTUyTDMzOC45IDU1NiIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjZmZmZmZmIiBzdHJva2Utd2lkdGg9IjEuMSIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIiBzdHJva2Utb3BhY2l0eT0iMSIvPjxwYXRoIGQ9Ik0zLjEgMEwzLjEgNEwzLjEgOEwzLjIgMTJMMy4yIDE2TDMuMyAyMEwzLjUgMjRMMy44IDI4TDQgMzAuNEw0LjIgMzJMNC44IDM2TDUuNiA0MEw2LjcgNDRMOCA0OEw4IDQ4LjFMOS41IDUyTDExLjIgNTZMMTIgNTcuN0wxMy4xIDYwTDE1LjEgNjRMMTYgNjUuN0wxNy4zIDY4TDE5LjUgNzJMMjAgNzIuOUwyMS45IDc2TDI0IDc5LjVMMjQuMyA4MEwyNy4xIDg0TDI4IDg1LjNMMzAuMyA4OEwzMiA4OS45TDM0LjIgOTJMMzYgOTMuNkwzOS4yIDk2TDQwIDk2LjZMNDQgOTkuM0w0NSAxMDBMNDggMTAxLjlMNTEgMTA0TDUyIDEwNC43TDU2IDEwNy43TDU2LjQgMTA4TDYwIDExMC44TDYxLjUgMTEyTDY0IDExNC4xTDY2LjQgMTE2TDY4IDExNy4zTDcxLjYgMTIwTDcyIDEyMC4zTDc2IDEyMi45TDc4LjEgMTI0TDgwIDEyNC45TDg0IDEyNi42TDg4IDEyNy45TDg4LjIgMTI4TDkyIDEyOS4xTDk2IDEzMC4yTDEwMCAxMzEuM0wxMDIuNiAxMzJMMTA0IDEzMi40TDEwOCAxMzMuNUwxMTIgMTM0LjhMMTE1LjcgMTM2TDExNiAxMzYuMUwxMjAgMTM3LjVMMTI0IDEzOC45TDEyNi45IDE0MEwxMjggMTQwLjRMMTMyIDE0Mi4xTDEzNiAxNDMuOUwxMzYuMyAxNDRMMTQwIDE0NS44TDE0NCAxNDhMMTQ0IDE0OEwxNDggMTUwLjRMMTUwLjQgMTUyTDE1MiAxNTMuMUwxNTUuOSAxNTZMMTU2IDE1Ni4xTDE2MCAxNTkuNEwxNjAuOCAxNjBMMTY0IDE2M0wxNjUuMiAxNjRMMTY4IDE2Ni44TDE2OS40IDE2OEwxNzIgMTcwLjhMMTczLjMgMTcyTDE3NiAxNzQuOUwxNzcuMSAxNzZMMTgwIDE3OS4zTDE4MC43IDE4MEwxODMuOCAxODRMMTg0IDE4NC4zTDE4Ni41IDE4OEwxODggMTkwLjdMMTg4LjcgMTkyTDE5MC43IDE5NkwxOTIgMTk4LjZMMTkyLjcgMjAwTDE5NC45IDIwNEwxOTYgMjA1LjhMMTk3LjQgMjA4TDIwMCAyMTEuNEwyMDAuNSAyMTJMMjA0IDIxNS45TDIwNC4xIDIxNkwyMDggMjIwTDIwOCAyMjBMMjEyIDIyMy44TDIxMi4yIDIyNEwyMTYgMjI3LjVMMjE2LjUgMjI4TDIyMCAyMzEuMkwyMjAuOCAyMzJMMjI0IDIzNC44TDIyNS4zIDIzNkwyMjggMjM4LjJMMjMwLjIgMjQwTDIzMiAyNDEuNEwyMzUuNSAyNDRMMjM2IDI0NC4zTDI0MCAyNDdMMjQxLjYgMjQ4TDI0NCAyNDkuNEwyNDggMjUxLjdMMjQ4LjYgMjUyTDI1MiAyNTMuOEwyNTYgMjU1LjdMMjU2LjYgMjU2TDI2MCAyNTcuNkwyNjQgMjU5LjRMMjY1LjIgMjYwTDI2OCAyNjEuM0wyNzIgMjYzLjFMMjczLjkgMjY0TDI3NiAyNjVMMjgwIDI2Ny4xTDI4MS44IDI2OEwyODQgMjY5LjNMMjg4IDI3MS42TDI4OC42IDI3MkwyOTIgMjc0LjRMMjk0LjIgMjc2TDI5NiAyNzcuNUwyOTkgMjgwTDMwMCAyODAuOUwzMDMuMyAyODRMMzA0IDI4NC44TDMwNy4yIDI4OEwzMDggMjg4LjhMMzExLjMgMjkyTDMxMiAyOTIuOEwzMTUuNiAyOTZMMzE2IDI5Ni40TDMyMCAyOTkuNkwzMjAuNyAzMDBMMzI0IDMwMi4zTDMyNy4xIDMwNEwzMjggMzA0LjVMMzMyIDMwNi41TDMzNS41IDMwOEwzMzYgMzA4LjJMMzQwIDMwOS45TDM0NCAzMTEuNkwzNDQuOSAzMTJMMzQ4IDMxMy41TDM1MiAzMTUuOEwzNTIuNCAzMTZMMzU2IDMxOC43TDM1Ny41IDMyMEwzNjAgMzIyLjRMMzYxLjYgMzI0TDM2NCAzMjYuOEwzNjUgMzI4TDM2OCAzMzEuOEwzNjguMSAzMzJMMzcxLjMgMzM2TDM3MiAzMzYuOUwzNzUuMSAzNDBMMzc2IDM0MC45TDM4MCAzNDMuNkwzODEuMSAzNDRMMzg0IDM0NS4yTDM4OCAzNDUuOUwzOTIgMzQ2LjJMMzk2IDM0Ni4yTDQwMCAzNDYuM0w0MDQgMzQ2LjRMNDA4IDM0Ni43TDQxMiAzNDcuMUw0MTYgMzQ3LjhMNDE2LjcgMzQ4TDQyMCAzNDguOUw0MjQgMzUwLjZMNDI2LjUgMzUyTDQyOCAzNTMuMkw0MzAuNSAzNTZMNDMyIDM1OS41TDQzMi4yIDM2MEw0MzIuNSAzNjRMNDMyIDM2Ny4yTDQzMS45IDM2OEw0MzAuNCAzNzJMNDI4IDM3Nkw0MjggMzc2TDQyNCAzNzkuN0w0MjMuNiAzODBMNDIwIDM4MS42TDQxNiAzODIuNEw0MTIgMzgyLjJMNDA4IDM4MS40TDQwNCAzODAuMUw0MDMuOCAzODBMNDAwIDM3OC4yTDM5NiAzNzZMMzk1LjkgMzc2TDM5MiAzNzMuNEwzODkuOSAzNzJMMzg4IDM3MC41TDM4NC41IDM2OEwzODQgMzY3LjVMMzgwIDM2NC42TDM3OC45IDM2NEwzNzYgMzYyLjJMMzcyIDM2MC44TDM2OCAzNjAuNEwzNjQgMzYwLjZMMzYwIDM2MS41TDM1NiAzNjIuOUwzNTQgMzY0TDM1MiAzNjVMMzQ4IDM2Ny45TDM0Ny45IDM2OEwzNDQuMSAzNzJMMzQ0IDM3Mi4xTDM0MS41IDM3NkwzNDAgMzc4LjlMMzM5LjUgMzgwTDMzOC4xIDM4NEwzMzcgMzg4TDMzNi4yIDM5MkwzMzYgMzkzLjNMMzM1LjYgMzk2TDMzNSA0MDBMMzM0LjYgNDA0TDMzNC4yIDQwOEwzMzMuOCA0MTJMMzMzLjQgNDE2TDMzMi45IDQyMEwzMzIuNCA0MjRMMzMyIDQyNi4yTDMzMS43IDQyOEwzMzEgNDMyTDMzMC4xIDQzNkwzMjkuMyA0NDBMMzI4LjYgNDQ0TDMyOCA0NDcuMUwzMjcuOCA0NDhMMzI3LjIgNDUyTDMyNi41IDQ1NkwzMjUuOCA0NjBMMzI1IDQ2NEwzMjQuMSA0NjhMMzI0IDQ2OC40TDMyMi45IDQ3MkwzMjEgNDc2TDMyMCA0NzcuNUwzMTggNDgwTDMxNiA0ODEuOEwzMTMuMSA0ODRMMzEyIDQ4NC43TDMwOCA0ODcuNEwzMDcuMiA0ODhMMzA0IDQ5MC4zTDMwMiA0OTJMMzAwIDQ5My43TDI5Ny44IDQ5NkwyOTYgNDk4TDI5NC40IDUwMEwyOTIgNTAzLjNMMjkxLjYgNTA0TDI4OS4xIDUwOEwyODggNTA5LjdMMjg2LjcgNTEyTDI4NC4xIDUxNkwyODQgNTE2LjJMMjgxLjQgNTIwTDI4MCA1MjEuN0wyNzguMiA1MjRMMjc2IDUyNi4zTDI3NC40IDUyOEwyNzIgNTMwLjFMMjY5LjggNTMyTDI2OCA1MzMuM0wyNjQuMyA1MzZMMjY0IDUzNi4yTDI2MCA1MzguOEwyNTguMSA1NDBMMjU2IDU0MS4zTDI1MiA1NDMuOEwyNTEuNiA1NDRMMjQ4IDU0Ni41TDI0NS45IDU0OEwyNDQgNTQ5LjZMMjQxLjUgNTUyTDI0MCA1NTMuN0wyMzguMiA1NTZNMjA1LjMgMEwyMDUuNiA0TDIwNS44IDhMMjA2LjIgMTJMMjA2LjggMTZMMjA3LjYgMjBMMjA4IDIxLjNMMjA4LjYgMjRMMjA5LjggMjhMMjExLjMgMzJMMjEyIDMzLjZMMjEzIDM2TDIxNSA0MEwyMTYgNDEuN0wyMTcuMyA0NEwyMjAgNDcuOEwyMjAuMSA0OEwyMjMuNiA1MkwyMjQgNTIuNEwyMjggNTUuOEwyMjguMiA1NkwyMzIgNTguNUwyMzQuNyA2MEwyMzYgNjAuNkwyNDAgNjIuM0wyNDQgNjMuNkwyNDUuMyA2NEwyNDggNjQuN0wyNTIgNjUuNEwyNTYgNjUuOUwyNjAgNjYuMkwyNjQgNjYuMkwyNjggNjZMMjcyIDY1LjdMMjc2IDY1LjFMMjgwIDY0LjVMMjgyLjQgNjRMMjg0IDYzLjdMMjg4IDYyLjlMMjkyIDYyLjJMMjk2IDYxLjRMMzAwIDYwLjdMMzA0IDYwLjFMMzA0LjYgNjBMMzA4IDU5LjVMMzEyIDU5TDMxNiA1OC41TDMyMCA1OEwzMjQgNTcuNkwzMjggNTcuNEwzMzIgNTcuM0wzMzYgNTcuNEwzNDAgNTcuOEwzNDQgNTguNEwzNDggNTkuMkwzNTEuNSA2MEwzNTIgNjAuMUwzNTYgNjEuMUwzNjAgNjIuMUwzNjQgNjNMMzY4IDYzLjhMMzY5LjcgNjRMMzcyIDY0LjJMMzc1LjcgNjRMMzc2IDY0TDM4MCA2MS4yTDM4MC43IDYwTDM4MS4xIDU2TDM4MC42IDUyTDM4MCA0OC45TDM3OS44IDQ4TDM3OSA0NEwzNzguMSA0MEwzNzcuNCAzNkwzNzYuOSAzMkwzNzYuNSAyOEwzNzYuMiAyNEwzNzYgMjEuNkwzNzUuOSAyMEwzNzUuNiAxNkwzNzUuMyAxMkwzNzQuOSA4TDM3NC40IDRMMzczLjggME0zNTUuNyA1NTZMMzU2IDU1NC40TDM1Ni41IDU1MkwzNTcgNTQ4TDM1Ny4xIDU0NEwzNTYuNyA1NDBMMzU2IDUzNi45TDM1NS44IDUzNkwzNTQuNCA1MzJMMzUyLjYgNTI4TDM1MiA1MjYuOEwzNTAuNSA1MjRMMzQ4LjMgNTIwTDM0OCA1MTkuM0wzNDYuMyA1MTZMMzQ0LjYgNTEyTDM0NCA1MDkuMUwzNDMuNyA1MDhMMzQ0IDUwNC40TDM0NCA1MDRMMzQ3IDUwMEwzNDggNDk5LjRMMzUyIDQ5Ny45TDM1NiA0OTdMMzYwIDQ5Ni41TDM2NCA0OTYuMkwzNjggNDk2LjFMMzcyIDQ5Ni4xTDM3NiA0OTYuM0wzODAgNDk2LjZMMzg0IDQ5Ni45TDM4OCA0OTcuM0wzOTIgNDk3LjZMMzk2IDQ5OEw0MDAgNDk4LjRMNDA0IDQ5OC45TDQwOCA0OTkuM0w0MTIgNDk5LjlMNDEyLjggNTAwTDQxNiA1MDAuNUw0MjAgNTAxLjFMNDI0IDUwMS45TDQyOCA1MDIuN0w0MzIgNTAzLjZMNDMzLjQgNTA0TDQzNiA1MDQuN0w0NDAgNTA1LjlMNDQ0IDUwNy4zTDQ0NS44IDUwOEw0NDggNTA4LjlMNDUyIDUxMC43TDQ1NC44IDUxMkw0NTYgNTEyLjZMNDYwIDUxNC42TDQ2Mi43IDUxNkw0NjQgNTE2LjZMNDY4IDUxOC41TDQ3MS44IDUyMEw0NzIgNTIwLjFMNDc2IDUyMS4zTDQ4MCA1MjIuMkw0ODQgNTIyLjlMNDg4IDUyMy4zTDQ5MiA1MjMuNUw0OTYgNTIzLjVMNTAwIDUyMy4zTDUwNCA1MjIuOEw1MDggNTIyLjJMNTEyIDUyMS4zTDUxNiA1MjAuNEw1MTcuMyA1MjBMNTIwIDUxOS4zTDUyNCA1MTguMUw1MjggNTE3TDUzMS44IDUxNkw1MzIgNTE2TDUzNiA1MTVMNTQwIDUxNC4zTDU0NCA1MTMuN0w1NDggNTEzLjJMNTUyIDUxMi45TDU1NiA1MTIuNUw1NjAgNTEyLjJMNTYzLjMgNTEyTDU2NCA1MTJMNTY4IDUxMS43TDU3MiA1MTEuNEw1NzYgNTExLjJMNTgwIDUxMS4xTDU4NCA1MTFMNTg4IDUxMS4yTDU5MiA1MTEuNkw1OTQgNTEyTDU5NiA1MTIuNEw2MDAgNTEzLjZMNjA0IDUxNS4yTDYwNS42IDUxNkw2MDggNTE3LjJMNjEyIDUxOS40TDYxMyA1MjBMNjE2IDUyMS43TDYyMCA1MjMuOEw2MjAuNSA1MjRMNjI0IDUyNS40TDYyOCA1MjYuNEw2MzIgNTI2LjlMNjM2IDUyNi44TDY0MCA1MjYuM0w2NDQgNTI1LjVMNjQ4IDUyNC40TDY0OS4yIDUyNEw2NTIgNTIzTDY1NiA1MjEuNkw2NjAgNTIwLjJMNjYwLjYgNTIwTDY2NCA1MTguOEw2NjggNTE3LjZMNjcyIDUxNi42TDY3NS4zIDUxNkw2NzYgNTE1LjhMNjgwIDUxNUw2ODQgNTEzLjlMNjg3LjggNTEyTDY4OCA1MTEuNkw2ODkuMiA1MDhMNjg4IDUwNC4zTDY4Ny45IDUwNEw2ODQuNiA1MDBMNjg0IDQ5OS41TDY4MC4xIDQ5Nkw2ODAgNDk1LjlMNjc2IDQ5Mi42TDY3NS40IDQ5Mkw2NzIgNDg5LjFMNjcxIDQ4OEw2NjggNDg1LjFMNjY3LjEgNDg0TDY2NCA0ODAuNEw2NjMuNyA0ODBMNjYwLjYgNDc2TDY2MCA0NzUuMUw2NTcuOSA0NzJMNjU2IDQ2OC45TDY1NS41IDQ2OEw2NTMuMyA0NjRMNjUyIDQ2MUw2NTEuNSA0NjBMNjUwLjEgNDU2TDY0OSA0NTJMNjQ4LjMgNDQ4TDY0OCA0NDUuNkw2NDcuOCA0NDRMNjQ3LjcgNDQwTDY0Ny43IDQzNkw2NDcuOSA0MzJMNjQ4IDQzMS41TDY0OC4zIDQyOEw2NDguOSA0MjRMNjQ5LjYgNDIwTDY1MC40IDQxNkw2NTEuMyA0MTJMNjUyIDQwOS43TDY1Mi41IDQwOEw2NTMuOCA0MDRMNjU1LjMgNDAwTDY1NiAzOTguNEw2NTcuMSAzOTZMNjU5LjEgMzkyTDY2MCAzOTAuMkw2NjEuMyAzODhMNjYzLjcgMzg0TDY2NCAzODMuNUw2NjYuNCAzODBMNjY4IDM3Ny42TDY2OS4xIDM3Nkw2NzIgMzcyTDY3MiAzNzJMNjc0LjggMzY4TDY3NiAzNjYuMkw2NzcuNSAzNjRMNjgwIDM2MEw2ODAgMzYwTDY4Mi40IDM1Nkw2ODQgMzUzLjVMNjg0LjkgMzUyTDY4Ny4zIDM0OEw2ODggMzQ3TDY4OS45IDM0NEw2OTIgMzQwLjhMNjkyLjUgMzQwTDY5NS4zIDMzNkw2OTYgMzM1TDY5OC4zIDMzMkw3MDAgMzI5LjhMNzAxLjUgMzI4TDcwNCAzMjUuMUw3MDUgMzI0TDcwOCAzMjAuOEw3MDguOCAzMjBMNzEyIDMxNi45TDcxMyAzMTZMNzE2IDMxMy4yTDcxNy41IDMxMkw3MjAgMzA5LjlMNzIyLjUgMzA4TDcyNCAzMDYuOEw3MjcuNyAzMDRMNzI4IDMwMy44TDczMiAzMDAuOEw3MzMuMSAzMDBMNzM2IDI5Ny44TDczOC4zIDI5Nkw3NDAgMjk0LjZMNzQzLjMgMjkyTDc0NCAyOTEuNEw3NDggMjg4LjNMNzQ4LjQgMjg4TDc1MiAyODUuNEw3NTQuMSAyODRMNzU2IDI4Mi43TDc2MCAyODAuM0w3NjAuNiAyODBMNzY0IDI3OC4xTDc2OCAyNzYuMkw3NjguNSAyNzZMNzcyIDI3NC42TDc3NiAyNzMuM0w3ODAgMjcyLjRMNzgyLjMgMjcyTDc4NCAyNzEuN0w3ODggMjcxLjFMNzkyIDI3MC42TDc5NiAyNjkuOEw4MDAgMjY4LjZMODAxLjQgMjY4TDgwNCAyNjYuNUw4MDcuMiAyNjRMODA4IDI2M0w4MTAgMjYwTDgxMS4yIDI1Nkw4MTEgMjUyTDgwOS4zIDI0OEw4MDggMjQ2LjRMODA1LjYgMjQ0TDgwNCAyNDIuOUw4MDAgMjQwLjNMNzk5LjUgMjQwTDc5NiAyMzguMUw3OTIuOCAyMzZMNzkyIDIzNS41TDc4OCAyMzIuM0w3ODcuNyAyMzJMNzg0IDIyOC4yTDc4My44IDIyOEw3ODAuNSAyMjRMNzgwIDIyMy40TDc3Ny4zIDIyMEw3NzYgMjE4LjRMNzc0IDIxNkw3NzIgMjEzLjdMNzcwLjUgMjEyTDc2OCAyMDkuNUw3NjYuNSAyMDhMNzY0IDIwNS45TDc2MS42IDIwNEw3NjAgMjAyLjlMNzU2IDIwMC40TDc1NS4zIDIwMEw3NTIgMTk4LjRMNzQ4IDE5Ni43TDc0Ni4xIDE5Nkw3NDQgMTk1LjNMNzQwIDE5NC4yTDczNiAxOTMuM0w3MzIgMTkyLjVMNzI5LjQgMTkyTDcyOCAxOTEuN0w3MjQgMTkxLjFMNzIwIDE5MC40TDcxNiAxODkuOEw3MTIgMTg5LjFMNzA4IDE4OC40TDcwNiAxODhMNzA0IDE4Ny42TDcwMCAxODYuOEw2OTYgMTg1LjlMNjkyIDE4NS4yTDY4OCAxODQuNUw2ODQuMyAxODRMNjg0IDE4My45TDY4MCAxODMuNUw2NzYgMTgzLjJMNjcyIDE4Mi43TDY2OCAxODJMNjY0IDE4MS4xTDY2MC4yIDE4MEw2NjAgMTgwTDY1NiAxNzguOUw2NTIgMTc4TDY0OCAxNzcuMUw2NDQgMTc2LjNMNjQyLjMgMTc2TDY0MCAxNzUuN0w2MzYgMTc1LjJMNjMyIDE3NC44TDYyOCAxNzQuNkw2MjQgMTc0LjRMNjIwIDE3NC4zTDYxNiAxNzQuM0w2MTIgMTc0LjRMNjA4IDE3NC42TDYwNCAxNzQuOEw2MDAgMTc1LjJMNTk2IDE3NS42TDU5My41IDE3Nkw1OTIgMTc2LjJMNTg4IDE3N0w1ODQgMTc3LjhMNTgwIDE3OC42TDU3NiAxNzkuM0w1NzIgMTc5LjhMNTY4LjggMTgwTDU2OCAxODBMNTY0LjYgMTgwTDU2NCAxODBMNTYwIDE3OS43TDU1NiAxNzkuMkw1NTIgMTc4LjVMNTQ4IDE3Ny42TDU0NCAxNzYuN0w1NDEuNCAxNzZMNTQwIDE3NS42TDUzNiAxNzQuNEw1MzIgMTczLjFMNTI4LjggMTcyTDUyOCAxNzEuN0w1MjQgMTcwLjFMNTIwIDE2OC40TDUxOS4yIDE2OEw1MTYgMTY2LjNMNTEyLjEgMTY0TDUxMiAxNjRMNTA4IDE2MS4yTDUwNi41IDE2MEw1MDQgMTU4TDUwMS42IDE1Nkw1MDAgMTU0LjdMNDk2LjggMTUyTDQ5NiAxNTEuNEw0OTIgMTQ4LjRMNDkxLjMgMTQ4TDQ4OCAxNDYuMUw0ODQgMTQ0LjJMNDgzLjUgMTQ0TDQ4MCAxNDIuOUw0NzYgMTQxLjlMNDcyIDE0MS4zTDQ2OCAxNDAuOUw0NjQgMTQwLjVMNDYwIDE0MC4xTDQ1OS4xIDE0MEw0NTYgMTM5LjZMNDUyIDEzOC44TDQ0OCAxMzcuNkw0NDQuMSAxMzZMNDQ0IDEzNS45TDQ0MCAxMzMuNUw0MzguMyAxMzJMNDM2IDEyOS45TDQzNC40IDEyOEw0MzIgMTI0LjhMNDMxLjUgMTI0TDQyOS4yIDEyMEw0MjggMTE3LjdMNDI3LjIgMTE2TDQyNS40IDExMkw0MjQgMTA4LjdMNDIzLjcgMTA4TDQyMi4xIDEwNEw0MjAuNyAxMDBMNDIwIDk3LjhMNDE5LjMgOTZMNDE4LjIgOTJMNDE3LjYgODhMNDE3LjYgODRMNDE4LjcgODBMNDIwIDc4LjFMNDIxLjMgNzZMNDI0IDczLjJMNDI1IDcyTDQyOCA2OUw0MjguOSA2OEw0MzIgNjQuNkw0MzIuNCA2NEw0MzUuNiA2MEw0MzYgNTkuNUw0MzguNCA1Nkw0NDAgNTMuOEw0NDEuMiA1Mkw0NDQgNDguMUw0NDQuMSA0OEw0NDcuMiA0NEw0NDggNDMuMUw0NTEuMSA0MEw0NTIgMzkuMkw0NTYgMzYuM0w0NTYuNSAzNkw0NjAgMzQuMkw0NjQgMzIuOEw0NjcuNCAzMkw0NjggMzEuOUw0NzIgMzEuMkw0NzYgMzAuOEw0ODAgMzAuNEw0ODQgMzAuMUw0ODggMjkuOEw0OTIgMjkuNEw0OTYgMjguOEw0OTkuNSAyOEw1MDAgMjcuOUw1MDQgMjYuNkw1MDggMjQuOUw1MDkuOCAyNEw1MTIgMjIuOUw1MTYgMjAuNEw1MTYuNyAyMEw1MjAgMTcuN0w1MjIuMyAxNkw1MjQgMTQuNkw1MjcuMSAxMkw1MjggMTEuMkw1MzEuMyA4TDUzMiA3LjNMNTM1IDRMNTM2IDIuN0w1MzguMSAwTTc2MyAwTDc2NCAzLjFMNzY0LjMgNEw3NjUuNyA4TDc2Ny4yIDEyTDc2OCAxNEw3NjguOCAxNkw3NzAuNyAyMEw3NzIgMjIuN0w3NzIuNiAyNEw3NzQuOCAyOEw3NzYgMzAuMkw3NzcgMzJMNzc5LjMgMzZMNzgwIDM3LjJMNzgxLjYgNDBMNzgzLjkgNDRMNzg0IDQ0LjJMNzg2LjIgNDhMNzg4IDUxLjFMNzg4LjUgNTJMNzkxIDU2TDc5MiA1Ny43TDc5My42IDYwTDc5NiA2My42TDc5Ni4zIDY0TDc5OS4xIDY4TDgwMCA2OS40TDgwMS43IDcyTDgwNCA3NS44TDgwNC4xIDc2TDgwNi4zIDgwTDgwOCA4My41TDgwOC4yIDg0TDgxMCA4OEw4MTEuNyA5Mkw4MTIgOTIuOEw4MTMuNCA5Nkw4MTUuMSAxMDBMODE2IDEwMi4xTDgxNi45IDEwNEw4MTkgMTA4TDgyMCAxMDkuOEw4MjEuNiAxMTJMODI0IDExNC44TDgyNS42IDExNkw4MjggMTE3LjRMODMyIDExOC43TDgzNiAxMTlMODQwIDExOC43TDg0NCAxMTcuOUw4NDggMTE2LjhMODUwIDExNkw4NTIgMTE1LjJMODU2IDExM0w4NTcuNCAxMTJMODYwIDExMEw4NjIuMSAxMDhMODY0IDEwNS45TDg2NS40IDEwNEw4NjggMTAwLjFMODY4LjEgMTAwTDg3MC4xIDk2TDg3MS44IDkyTDg3MiA5MS41TDg3My4zIDg4TDg3NC42IDg0TDg3NS45IDgwTDg3NiA3OS41TDg3Ny4xIDc2TDg3OC4zIDcyTDg3OS43IDY4TDg4MCA2Ny4xTDg4MSA2NEw4ODIuNCA2MEw4ODMuNyA1Nkw4ODQgNTUuMUw4ODUuMSA1Mkw4ODYuNSA0OEw4ODggNDQuNEw4ODguMiA0NEw4OTAuNSA0MEw4OTIgMzcuOUw4OTMuOSAzNkw4OTYgMzQuM0w5MDAgMzIuNUw5MDMgMzJMOTA0IDMxLjlNOTA0IDQ0N0w5MDIuMiA0NDRMOTAwIDQ0MC45TDg5OS4zIDQ0MEw4OTYgNDM2LjFMODk1LjkgNDM2TDg5MiA0MzIuMUw4OTEuOSA0MzJMODg4IDQyOC41TDg4Ny40IDQyOEw4ODQgNDI1LjFMODgyLjcgNDI0TDg4MCA0MjEuN0w4NzggNDIwTDg3NiA0MTguMUw4NzMuOCA0MTZMODcyIDQxNC4xTDg3MCA0MTJMODY4IDQwOS40TDg2Ni45IDQwOEw4NjQuMSA0MDRMODY0IDQwMy44TDg2MS43IDQwMEw4NjAgMzk2LjlMODU5LjUgMzk2TDg1Ny43IDM5Mkw4NTYuMiAzODhMODU2IDM4Ny4xTDg1NS4yIDM4NEw4NTQuOCAzODBMODU1IDM3Nkw4NTUuOCAzNzJMODU2IDM3MS40TDg1Ny4zIDM2OEw4NTkuMyAzNjRMODYwIDM2Mi44TDg2MS44IDM2MEw4NjQgMzU2LjdMODY0LjUgMzU2TDg2Ny4yIDM1Mkw4NjggMzUwLjlMODY5LjggMzQ4TDg3MiAzNDQuNUw4NzIuMyAzNDRMODc0LjUgMzQwTDg3NiAzMzcuM0w4NzYuNyAzMzZMODc4LjkgMzMyTDg4MCAzMzAuM0w4ODEuNCAzMjhMODg0IDMyNC4xTDg4NC4xIDMyNEw4ODcuMSAzMjBMODg4IDMxOUw4OTAuNyAzMTZMODkyIDMxNC42TDg5NC43IDMxMkw4OTYgMzEwLjlMODk5LjUgMzA4TDkwMCAzMDcuN0w5MDQgMzA1TTkwNCA1NDQuM0w5MDQgNTQ0TDkwMy41IDU0MEw5MDMuMyA1MzZMOTAzLjEgNTMyTDkwMi45IDUyOEw5MDIuOCA1MjRMOTAyLjcgNTIwTDkwMi42IDUxNkw5MDIuNiA1MTJMOTAyLjcgNTA4TDkwMi45IDUwNEw5MDMuMyA1MDBMOTAzLjcgNDk2TDkwNCA0OTMuOCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjZmZmZmZmIiBzdHJva2Utd2lkdGg9IjEuMSIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIiBzdHJva2Utb3BhY2l0eT0iMSIvPjxwYXRoIGQ9Ik0zNTkuMyAwTDM1OC42IDRMMzU3LjUgOEwzNTYuMiAxMkwzNTYgMTIuNUwzNTQuNCAxNkwzNTIuNSAyMEwzNTIgMjAuOUwzNTAgMjRMMzQ4IDI2LjdMMzQ2LjcgMjhMMzQ0IDMwLjNMMzQxLjIgMzJMMzQwIDMyLjZMMzM2IDM0LjNMMzMyIDM1LjlMMzMxLjggMzZMMzI4IDM3LjNMMzI0IDM4LjhMMzIwLjcgNDBMMzIwIDQwLjJMMzE2IDQxLjZMMzEyIDQzTDMwOS4zIDQ0TDMwOCA0NC40TDMwNCA0NS43TDMwMCA0Ni45TDI5Ni4zIDQ4TDI5NiA0OC4xTDI5MiA0OS4xTDI4OCA1MC4xTDI4NCA1MUwyODAgNTEuOUwyNzkuNiA1MkwyNzYgNTIuN0wyNzIgNTMuM0wyNjggNTMuOEwyNjQgNTRMMjYwIDUzLjlMMjU2IDUzLjVMMjUyIDUyLjdMMjQ5LjUgNTJMMjQ4IDUxLjVMMjQ0IDQ5LjZMMjQxLjQgNDhMMjQwIDQ2LjlMMjM2LjggNDRMMjM2IDQzLjFMMjMzLjggNDBMMjMyIDM2LjVMMjMxLjggMzZMMjMwLjYgMzJMMjMwLjEgMjhMMjMwLjIgMjRMMjMwLjggMjBMMjMxLjcgMTZMMjMyIDE0LjlMMjMyLjkgMTJMMjM0LjEgOEwyMzUuMiA0TDIzNiAwLjJMMjM2IDBNNTU4LjkgMEw1NTcuNSA0TDU1NiA3LjVMNTU1LjggOEw1NTMuMyAxMkw1NTIgMTMuNUw1NDkuNiAxNkw1NDggMTcuNEw1NDQuNSAyMEw1NDQgMjAuM0w1NDAgMjIuOUw1MzguMiAyNEw1MzYgMjUuMkw1MzIgMjcuNUw1MzEuMiAyOEw1MjggMjkuOEw1MjQuMSAzMkw1MjQgMzJMNTIwIDM0LjJMNTE2LjcgMzZMNTE2IDM2LjRMNTEyIDM4LjNMNTA4LjEgNDBMNTA4IDQwLjFMNTA0IDQxLjRMNTAwIDQyLjVMNDk2IDQzLjNMNDkyIDQzLjlMNDkwLjggNDRMNDg4IDQ0LjNMNDg0IDQ0LjhMNDgwIDQ1LjJMNDc2IDQ1LjlMNDcyIDQ2LjhMNDY4LjMgNDhMNDY4IDQ4LjFMNDY0IDUwLjJMNDYxLjYgNTJMNDYwIDUzLjNMNDU3LjUgNTZMNDU2IDU3LjhMNDU0LjUgNjBMNDUyIDY0TDQ1MiA2NEw0NDkuOSA2OEw0NDggNzEuN0w0NDcuOSA3Mkw0NDYgNzZMNDQ0LjQgODBMNDQ0IDgxLjFMNDQyLjkgODRMNDQxLjggODhMNDQxLjEgOTJMNDQxIDk2TDQ0MS40IDEwMEw0NDIuNCAxMDRMNDQ0IDEwNy43TDQ0NC4xIDEwOEw0NDYuOSAxMTJMNDQ4IDExMy4yTDQ1MS40IDExNkw0NTIgMTE2LjRMNDU2IDExOC40TDQ2MCAxMTkuN0w0NjEgMTIwTDQ2NCAxMjAuN0w0NjggMTIxLjVMNDcyIDEyMi4yTDQ3NiAxMjMuMUw0NzkuNiAxMjRMNDgwIDEyNC4xTDQ4NCAxMjUuM0w0ODggMTI2LjdMNDkxLjEgMTI4TDQ5MiAxMjguNEw0OTYgMTMwLjNMNDk5LjMgMTMyTDUwMCAxMzIuNEw1MDQgMTM0LjdMNTA2LjEgMTM2TDUwOCAxMzcuMkw1MTIgMTM5LjhMNTEyLjQgMTQwTDUxNiAxNDIuMkw1MTkuNSAxNDRMNTIwIDE0NC4zTDUyNCAxNDUuOUw1MjggMTQ2LjhMNTMyIDE0N0w1MzYgMTQ2LjNMNTQwIDE0NC43TDU0MS4yIDE0NEw1NDQgMTQyLjJMNTQ2LjkgMTQwTDU0OCAxMzkuM0w1NTIgMTM2LjdMNTUzLjEgMTM2TDU1NiAxMzQuN0w1NjAgMTMzLjNMNTY0IDEzMi40TDU2OCAxMzIuMkw1NzIgMTMyLjdMNTc2IDEzNEw1ODAgMTM2TDU4MCAxMzZMNTg0IDEzOC45TDU4NS40IDE0MEw1ODggMTQxLjlMNTkxLjMgMTQ0TDU5MiAxNDQuNEw1OTYgMTQ2LjJMNjAwIDE0Ny42TDYwMS43IDE0OEw2MDQgMTQ4LjVMNjA4IDE0OUw2MTIgMTQ5LjRMNjE2IDE0OS41TDYyMCAxNDkuNkw2MjQgMTQ5LjRMNjI4IDE0OS4xTDYzMiAxNDguNkw2MzUuOCAxNDhMNjM2IDE0OEw2NDAgMTQ2LjlMNjQ0IDE0NS40TDY0NyAxNDRMNjQ4IDE0My41TDY1MiAxNDEuM0w2NTQuMSAxNDBMNjU2IDEzOUw2NjAgMTM3TDY2Mi4zIDEzNkw2NjQgMTM1LjRMNjY4IDEzNC40TDY3MiAxMzRMNjc2IDEzNC41TDY4MCAxMzUuOEw2ODAuMyAxMzZMNjg0IDEzOC41TDY4NS43IDE0MEw2ODggMTQyLjJMNjg5LjUgMTQ0TDY5MiAxNDdMNjkyLjcgMTQ4TDY5NS43IDE1Mkw2OTYgMTUyLjRMNjk4LjUgMTU2TDcwMCAxNTcuOUw3MDEuNiAxNjBMNzA0IDE2Mi44TDcwNS4xIDE2NEw3MDggMTY2LjlMNzA5LjIgMTY4TDcxMiAxNzAuMkw3MTQuNiAxNzJMNzE2IDE3Mi44TDcyMCAxNzQuOUw3MjIuOCAxNzZMNzI0IDE3Ni41TDcyOCAxNzcuN0w3MzIgMTc4LjdMNzM2IDE3OS41TDczOSAxODBMNzQwIDE4MC4yTDc0NCAxODAuOEw3NDggMTgxLjNMNzUyIDE4MS45TDc1NiAxODIuNkw3NjAgMTgzLjRMNzYyLjUgMTg0TDc2NCAxODQuNEw3NjggMTg1LjdMNzcyIDE4Ny4yTDc3My43IDE4OEw3NzYgMTg5LjFMNzgwIDE5MS4zTDc4MS4yIDE5Mkw3ODQgMTkzLjhMNzg3IDE5Nkw3ODggMTk2LjhMNzkxLjcgMjAwTDc5MiAyMDAuM0w3OTUuOCAyMDRMNzk2IDIwNC4yTDc5OS41IDIwOEw4MDAgMjA4LjVMODAzLjMgMjEyTDgwNCAyMTIuN0w4MDcuNCAyMTZMODA4IDIxNi41TDgxMiAyMTkuN0w4MTIuNCAyMjBMODE2IDIyMi43TDgxNy42IDIyNEw4MjAgMjI2TDgyMi4yIDIyOEw4MjQgMjI5LjhMODI1LjggMjMyTDgyOCAyMzUuMkw4MjguNSAyMzZMODMwLjMgMjQwTDgzMS41IDI0NEw4MzIgMjQ3LjJMODMyLjEgMjQ4TDgzMi4yIDI1Mkw4MzIgMjU0LjNMODMxLjggMjU2TDgzMC45IDI2MEw4MjkuNiAyNjRMODI4IDI2Ny40TDgyNy43IDI2OEw4MjUuMyAyNzJMODI0IDI3My44TDgyMi4zIDI3Nkw4MjAgMjc4LjVMODE4LjQgMjgwTDgxNiAyODIuMUw4MTMuMSAyODRMODEyIDI4NC43TDgwOCAyODYuN0w4MDQuNSAyODhMODA0IDI4OC4yTDgwMCAyODkuM0w3OTYgMjkwLjFMNzkyIDI5MC44TDc4OCAyOTEuNUw3ODUuNCAyOTJMNzg0IDI5Mi4zTDc4MCAyOTMuM0w3NzYgMjk0LjZMNzcyLjUgMjk2TDc3MiAyOTYuMkw3NjggMjk4LjFMNzY0LjcgMzAwTDc2NCAzMDAuNEw3NjAgMzAyLjdMNzU4IDMwNEw3NTYgMzA1LjJMNzUyIDMwNy43TDc1MS41IDMwOEw3NDggMzEwLjFMNzQ0LjkgMzEyTDc0NCAzMTIuNUw3NDAgMzE0LjhMNzM3LjkgMzE2TDczNiAzMTdMNzMyIDMxOS4yTDczMC43IDMyMEw3MjggMzIxLjVMNzI0LjEgMzI0TDcyNCAzMjQuMUw3MjAgMzI3TDcxOC43IDMyOEw3MTYgMzMwLjNMNzE0LjMgMzMyTDcxMiAzMzQuM0w3MTAuNSAzMzZMNzA4IDMzOS4xTDcwNy4zIDM0MEw3MDQuNSAzNDRMNzA0IDM0NC45TDcwMi4xIDM0OEw3MDAgMzUxLjlMNjk5LjkgMzUyTDY5Ny45IDM1Nkw2OTYgMzU5LjlMNjk2IDM2MEw2OTQgMzY0TDY5Mi4xIDM2OEw2OTIgMzY4LjNMNjkwIDM3Mkw2ODggMzc1LjdMNjg3LjggMzc2TDY4NS4yIDM4MEw2ODQgMzgxLjdMNjgyLjMgMzg0TDY4MCAzODYuOEw2NzkgMzg4TDY3NiAzOTEuNUw2NzUuNiAzOTJMNjcyLjQgMzk2TDY3MiAzOTYuNUw2NjkuNiA0MDBMNjY4IDQwMi42TDY2Ny4zIDQwNEw2NjUuNCA0MDhMNjY0IDQxMS41TDY2My44IDQxMkw2NjIuNyA0MTZMNjYxLjggNDIwTDY2MS4yIDQyNEw2NjAuOSA0MjhMNjYwLjggNDMyTDY2MSA0MzZMNjYxLjQgNDQwTDY2Mi4xIDQ0NEw2NjMuMiA0NDhMNjY0IDQ1MC40TDY2NC42IDQ1Mkw2NjYuNCA0NTZMNjY4IDQ1OC44TDY2OC43IDQ2MEw2NzEuNSA0NjRMNjcyIDQ2NC43TDY3NC44IDQ2OEw2NzYgNDY5LjJMNjc4LjkgNDcyTDY4MCA0NzIuOUw2ODQgNDc2TDY4NCA0NzZMNjg4IDQ3OC43TDY5MC4xIDQ4MEw2OTIgNDgxLjJMNjk2IDQ4My42TDY5Ni44IDQ4NEw3MDAgNDg2TDcwMy4yIDQ4OEw3MDQgNDg4LjVMNzA4IDQ5MS4zTDcwOC45IDQ5Mkw3MTIgNDk0LjdMNzEzLjQgNDk2TDcxNiA0OTlMNzE2LjggNTAwTDcxOSA1MDRMNzIwIDUwNi44TDcyMC40IDUwOEw3MjEuMSA1MTJMNzIxLjMgNTE2TDcyMSA1MjBMNzIwLjYgNTI0TDcyMCA1MjcuNkw3MTkuOSA1MjhMNzE5LjIgNTMyTDcxOC42IDUzNkw3MTggNTQwTDcxNy41IDU0NEw3MTcgNTQ4TDcxNi40IDU1Mkw3MTYgNTUzLjhMNzE1LjQgNTU2TTc1MC42IDBMNzUxIDRMNzUxLjUgOEw3NTIgMTEuNkw3NTIuMSAxMkw3NTIuOCAxNkw3NTMuOSAyMEw3NTUuNCAyNEw3NTYgMjUuM0w3NTcuMyAyOEw3NTkuNSAzMkw3NjAgMzIuOEw3NjEuOCAzNkw3NjQgMzkuNUw3NjQuMyA0MEw3NjYuNSA0NEw3NjggNDYuN0w3NjguNyA0OEw3NzAuNiA1Mkw3NzIgNTQuOUw3NzIuNSA1Nkw3NzQuNCA2MEw3NzYgNjMuMUw3NzYuNCA2NEw3NzguNiA2OEw3ODAgNzAuNEw3ODEgNzJMNzgzLjUgNzZMNzg0IDc2LjdMNzg2LjIgODBMNzg4IDgyLjZMNzg5IDg0TDc5MS42IDg4TDc5MiA4OC43TDc5NCA5Mkw3OTYgOTUuOUw3OTYgOTZMNzk3LjggMTAwTDc5OS4yIDEwNEw4MDAgMTA2LjhMODAwLjQgMTA4TDgwMS40IDExMkw4MDIuMyAxMTZMODAzLjIgMTIwTDgwNCAxMjNMODA0LjMgMTI0TDgwNS42IDEyOEw4MDcuNCAxMzJMODA4IDEzM0w4MTAuMyAxMzZMODEyIDEzNy43TDgxNS44IDE0MEw4MTYgMTQwLjFMODIwIDE0MS4xTDgyNCAxNDEuMkw4MjggMTQwLjZMODMwLjMgMTQwTDgzMiAxMzkuNkw4MzYgMTM4LjNMODQwIDEzNi45TDg0Mi4zIDEzNkw4NDQgMTM1LjRMODQ4IDEzMy44TDg1MiAxMzIuM0w4NTIuNyAxMzJMODU2IDEzMC42TDg2MCAxMjguN0w4NjEuNCAxMjhMODY0IDEyNi41TDg2Ny42IDEyNEw4NjggMTIzLjdMODcxLjkgMTIwTDg3MiAxMTkuOUw4NzQuOSAxMTZMODc2IDExNC4zTDg3Ny4yIDExMkw4NzkuMSAxMDhMODgwIDEwNkw4ODAuOCAxMDRMODgyLjIgMTAwTDg4My42IDk2TDg4NCA5NC45TDg4NSA5Mkw4ODYuMyA4OEw4ODcuNyA4NEw4ODggODMuM0w4ODkuMyA4MEw4OTEuMSA3Nkw4OTIgNzRMODkzLjEgNzJMODk1LjQgNjhMODk2IDY2LjlMODk4IDY0TDkwMCA2MS4zTDkwMS4zIDYwTDkwNCA1Ny40TTAgNTkuN0wwLjEgNjBMMS40IDY0TDIuOCA2OEw0IDcxLjVMNC4yIDcyTDUuNSA3Nkw2LjggODBMOCA4My42TDguMSA4NEw5LjUgODhMMTEuMSA5MkwxMiA5NEwxMyA5NkwxNS43IDEwMEwxNiAxMDAuM0wxOS41IDEwNEwyMCAxMDQuNEwyNCAxMDcuNkwyNC41IDEwOEwyOCAxMTAuM0wzMC41IDExMkwzMiAxMTIuOUwzNiAxMTUuNUwzNi43IDExNkw0MCAxMTguM0w0Mi4zIDEyMEw0NCAxMjEuNEw0NyAxMjRMNDggMTI0LjlMNTEuMSAxMjhMNTIgMTI5TDU0LjggMTMyTDU2IDEzMy41TDU4LjQgMTM2TDYwIDEzNy45TDYyLjIgMTQwTDY0IDE0MS44TDY3LjMgMTQ0TDY4IDE0NC41TDcyIDE0Nkw3NiAxNDYuNUw4MCAxNDYuNEw4NCAxNDZMODggMTQ1LjVMOTIgMTQ1LjFMOTYgMTQ0LjlMMTAwIDE0NUwxMDQgMTQ1LjNMMTA4IDE0NS45TDExMiAxNDYuOEwxMTYgMTQ3LjhMMTE2LjUgMTQ4TDEyMCAxNDkuMkwxMjQgMTUwLjZMMTI3LjMgMTUyTDEyOCAxNTIuM0wxMzIgMTU0LjNMMTM1IDE1NkwxMzYgMTU2LjZMMTQwIDE1OS4zTDE0MC45IDE2MEwxNDQgMTYyLjZMMTQ1LjYgMTY0TDE0OCAxNjYuNUwxNDkuNCAxNjhMMTUyIDE3MS4xTDE1Mi43IDE3MkwxNTUuNSAxNzZMMTU2IDE3Ni44TDE1OCAxODBMMTYwIDE4My40TDE2MC40IDE4NEwxNjIuNiAxODhMMTY0IDE5MC43TDE2NC43IDE5MkwxNjYuOCAxOTZMMTY4IDE5OC4zTDE2OC45IDIwMEwxNzEuMSAyMDRMMTcyIDIwNS42TDE3My40IDIwOEwxNzYgMjEyTDE3NiAyMTJMMTc5LjIgMjE2TDE4MCAyMTYuOEwxODMuMSAyMjBMMTg0IDIyMC44TDE4Ny45IDIyNEwxODggMjI0TDE5MiAyMjYuOEwxOTMuOCAyMjhMMTk2IDIyOS4zTDIwMCAyMzEuN0wyMDAuNCAyMzJMMjA0IDIzNC4xTDIwNyAyMzZMMjA4IDIzNi42TDIxMiAyMzkuMUwyMTMuMyAyNDBMMjE2IDI0MS43TDIxOS4zIDI0NEwyMjAgMjQ0LjVMMjI0IDI0Ny4xTDIyNS4zIDI0OEwyMjggMjQ5LjdMMjMxLjcgMjUyTDIzMiAyNTIuMkwyMzYgMjU0LjVMMjM4LjcgMjU2TDI0MCAyNTYuN0wyNDQgMjU4LjdMMjQ2LjggMjYwTDI0OCAyNjAuNkwyNTIgMjYyLjRMMjU1LjUgMjY0TDI1NiAyNjQuMkwyNjAgMjY2LjFMMjY0IDI2Ny45TDI2NC4xIDI2OEwyNjggMjY5LjlMMjcyIDI3MkwyNzIuMSAyNzJMMjc2IDI3NC4zTDI3OC45IDI3NkwyODAgMjc2LjhMMjg0IDI3OS43TDI4NC40IDI4MEwyODggMjgzLjJMMjg4LjkgMjg0TDI5MiAyODcuM0wyOTIuNiAyODhMMjk1LjggMjkyTDI5NiAyOTIuM0wyOTguNiAyOTZMMzAwIDI5OC4zTDMwMS4yIDMwMEwzMDMuNyAzMDRMMzA0IDMwNC42TDMwNi4yIDMwOEwzMDggMzEwLjhMMzA4LjkgMzEyTDMxMS42IDMxNkwzMTIgMzE2LjZMMzE0LjYgMzIwTDMxNiAzMjIuMUwzMTcuNSAzMjRMMzIwIDMyNy43TDMyMC4yIDMyOEwzMjIuOCAzMzJMMzI0IDMzNC44TDMyNC42IDMzNkwzMjUuOCAzNDBMMzI2LjIgMzQ0TDMyNiAzNDhMMzI1LjUgMzUyTDMyNC44IDM1NkwzMjQuMSAzNjBMMzI0IDM2MC4zTDMyMy41IDM2NEwzMjIuOSAzNjhMMzIyLjUgMzcyTDMyMi4xIDM3NkwzMjEuOCAzODBMMzIxLjUgMzg0TDMyMS4zIDM4OEwzMjEuMSAzOTJMMzIxIDM5NkwzMjAuOCA0MDBMMzIwLjUgNDA0TDMyMC4zIDQwOEwzMjAgNDExLjRMMzIwIDQxMkwzMTkuNiA0MTZMMzE5LjEgNDIwTDMxOC42IDQyNEwzMTguMSA0MjhMMzE3LjUgNDMyTDMxNi44IDQzNkwzMTYuMSA0NDBMMzE2IDQ0MC42TDMxNS4zIDQ0NEwzMTQuMyA0NDhMMzEzLjEgNDUyTDMxMiA0NTQuOEwzMTEuNSA0NTZMMzA5LjQgNDYwTDMwOCA0NjIuMkwzMDYuNyA0NjRMMzA0IDQ2Ny4yTDMwMy4zIDQ2OEwzMDAgNDcxLjRMMjk5LjQgNDcyTDI5NiA0NzUuMkwyOTUuMiA0NzZMMjkyIDQ3OS4yTDI5MS4yIDQ4MEwyODggNDgzLjVMMjg3LjYgNDg0TDI4NC40IDQ4OEwyODQgNDg4LjVMMjgxLjYgNDkyTDI4MCA0OTQuNUwyNzkuMSA0OTZMMjc2LjggNTAwTDI3NiA1MDEuNUwyNzQuNiA1MDRMMjcyLjMgNTA4TDI3MiA1MDguNUwyNjkuOCA1MTJMMjY4IDUxNC41TDI2Ni44IDUxNkwyNjQgNTE5LjNMMjYzLjMgNTIwTDI2MCA1MjMuMUwyNTguOSA1MjRMMjU2IDUyNi4yTDI1My4yIDUyOEwyNTIgNTI4LjhMMjQ4IDUzMUwyNDYgNTMyTDI0NCA1MzNMMjQwIDUzNS4xTDIzOC41IDUzNkwyMzYgNTM3LjZMMjMyLjkgNTQwTDIzMiA1NDAuOEwyMjkuMSA1NDRMMjI4IDU0NS41TDIyNi40IDU0OEwyMjQuNCA1NTJMMjI0IDU1M0wyMjIuOCA1NTZNODkzLjQgNTU2TDg5Mi4zIDU1Mkw4OTIgNTUwLjZMODkxLjUgNTQ4TDg5MC45IDU0NEw4OTAuNiA1NDBMODkwLjUgNTM2TDg5MC41IDUzMkw4OTAuNiA1MjhMODkwLjcgNTI0TDg5MC45IDUyMEw4OTEgNTE2TDg5MS4yIDUxMkw4OTEuNSA1MDhMODkxLjggNTA0TDg5MiA1MDAuNUw4OTIgNTAwTDg5Mi4zIDQ5Nkw4OTIuNiA0OTJMODkyLjkgNDg4TDg5My4zIDQ4NEw4OTMuNyA0ODBMODk0IDQ3Nkw4OTQuMyA0NzJMODk0LjMgNDY4TDg5NC4xIDQ2NEw4OTMuNSA0NjBMODkyLjUgNDU2TDg5MiA0NTQuN0w4OTAuOSA0NTJMODg4LjcgNDQ4TDg4OCA0NDdMODg1LjggNDQ0TDg4NCA0NDEuOUw4ODIuMyA0NDBMODgwIDQzNy44TDg3OC4xIDQzNkw4NzYgNDM0LjFMODczLjYgNDMyTDg3MiA0MzAuN0w4NjguOSA0MjhMODY4IDQyNy4zTDg2NC4zIDQyNEw4NjQgNDIzLjdMODYwLjIgNDIwTDg2MCA0MTkuOEw4NTYuNSA0MTZMODU2IDQxNS40TDg1MyA0MTJMODUyIDQxMC44TDg0OS42IDQwOEw4NDggNDA2TDg0Ni4zIDQwNEw4NDQgNDAxTDg0My4yIDQwMEw4NDAuNSAzOTZMODQwIDM5NS4xTDgzOC4yIDM5Mkw4MzYuNiAzODhMODM2IDM4Nkw4MzUuNSAzODRMODM1IDM4MEw4MzUgMzc2TDgzNS40IDM3Mkw4MzYgMzY5LjNMODM2LjMgMzY4TDgzNy41IDM2NEw4MzguOSAzNjBMODQwIDM1Ny40TDg0MC42IDM1Nkw4NDIuNiAzNTJMODQ0IDM0OS4xTDg0NC42IDM0OEw4NDYuOCAzNDRMODQ4IDM0Mkw4NDkuMyAzNDBMODUxLjkgMzM2TDg1MiAzMzUuOUw4NTUgMzMyTDg1NiAzMzAuN0w4NTguMyAzMjhMODYwIDMyNi4xTDg2MS45IDMyNEw4NjQgMzIxLjhMODY1LjcgMzIwTDg2OCAzMTcuN0w4NjkuNiAzMTZMODcyIDMxMy43TDg3My43IDMxMkw4NzYgMzA5LjhMODc3LjkgMzA4TDg4MCAzMDZMODgyLjIgMzA0TDg4NCAzMDIuNEw4ODYuNyAzMDBMODg4IDI5OC45TDg5MS42IDI5Nkw4OTIgMjk1LjZMODk2IDI5Mi43TDg5Ny4xIDI5Mkw5MDAgMjkwTDkwMy42IDI4OEw5MDQgMjg3LjhNMzcxLjMgNTU2TDM3MiA1NTMuMkwzNzIuMyA1NTJMMzczLjIgNTQ4TDM3My44IDU0NEwzNzQuMyA1NDBMMzc0LjYgNTM2TDM3NC45IDUzMkwzNzUuNCA1MjhMMzc2IDUyNS4xTDM3Ni4zIDUyNEwzNzguNSA1MjBMMzgwIDUxOC42TDM4NCA1MTZMMzg0IDUxNkwzODggNTE0LjdMMzkyIDUxMy44TDM5NiA1MTMuMkw0MDAgNTEyLjhMNDA0IDUxMi43TDQwOCA1MTIuOEw0MTIgNTEzLjFMNDE2IDUxMy42TDQyMCA1MTQuNEw0MjQgNTE1LjRMNDI1LjkgNTE2TDQyOCA1MTYuN0w0MzIgNTE4LjRMNDM1LjQgNTIwTDQzNiA1MjAuM0w0NDAgNTIyLjdMNDQyLjEgNTI0TDQ0NCA1MjUuM0w0NDggNTI3LjlMNDQ4LjMgNTI4TDQ1MiA1MzAuM0w0NTUuNSA1MzJMNDU2IDUzMi4zTDQ2MCA1MzMuOEw0NjQgNTM0LjhMNDY4IDUzNS40TDQ3MiA1MzUuOEw0NzYgNTM1LjlMNDgwIDUzNS45TDQ4NCA1MzUuOEw0ODggNTM1LjVMNDkyIDUzNS4yTDQ5NiA1MzQuOEw1MDAgNTM0LjRMNTA0IDUzMy44TDUwOCA1MzMuMUw1MTIgNTMyLjJMNTEyLjkgNTMyTDUxNiA1MzEuMkw1MjAgNTMwLjFMNTI0IDUyOUw1MjcuNiA1MjhMNTI4IDUyNy45TDUzMiA1MjYuOUw1MzYgNTI2TDU0MCA1MjUuNEw1NDQgNTI0LjlMNTQ4IDUyNC43TDU1MiA1MjQuN0w1NTYgNTI0LjhMNTYwIDUyNS4xTDU2NCA1MjUuNkw1NjggNTI2LjNMNTcyIDUyNy4xTDU3NiA1MjhMNTc2IDUyOEw1ODAgNTI5LjFMNTg0IDUzMC40TDU4OCA1MzEuN0w1ODkgNTMyTDU5MiA1MzMuMkw1OTYgNTM0LjhMNTk4LjcgNTM2TDYwMCA1MzYuNkw2MDQgNTM4LjZMNjA2LjcgNTQwTDYwOCA1NDAuN0w2MTIgNTQyLjVMNjE2IDU0My45TDYxNi4zIDU0NEw2MjAgNTQ1TDYyNCA1NDUuNkw2MjggNTQ1LjlMNjMyIDU0NS44TDYzNiA1NDUuNUw2NDAgNTQ1TDY0NCA1NDQuNEw2NDYuOSA1NDRMNjQ4IDU0My44TDY1MiA1NDMuNEw2NTYgNTQzLjJMNjYwIDU0My40TDY2Mi44IDU0NEw2NjQgNTQ0LjNMNjY4IDU0Ni4yTDY3MC42IDU0OEw2NzIgNTQ5LjRMNjc0LjMgNTUyTDY3NiA1NTQuNUw2NzYuOSA1NTYiIGZpbGw9Im5vbmUiIHN0cm9rZT0iI2ZmZmZmZiIgc3Ryb2tlLXdpZHRoPSIxLjEiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCIgc3Ryb2tlLW9wYWNpdHk9IjEiLz48cGF0aCBkPSJNMjU5IDBMMjU4LjQgNEwyNTcuNSA4TDI1Ni41IDEyTDI1NiAxMy45TDI1NS40IDE2TDI1NC42IDIwTDI1NC4zIDI0TDI1NC44IDI4TDI1NiAzMUwyNTYuNiAzMkwyNjAgMzUuMkwyNjEuNCAzNkwyNjQgMzdMMjY4IDM3LjhMMjcyIDM4TDI3NiAzNy44TDI4MCAzNy4yTDI4NCAzNi4zTDI4NC44IDM2TDI4OCAzNC44TDI5MiAzM0wyOTMuOSAzMkwyOTYgMzAuNkwyOTkuNSAyOEwzMDAgMjcuNkwzMDMuNyAyNEwzMDQgMjMuNkwzMDcuMSAyMEwzMDggMTguN0wzMTAuMSAxNkwzMTIgMTMuNEwzMTMuMSAxMkwzMTYgOC43TDMxNi43IDhMMzIwIDUuMUwzMjEuNCA0TDMyNCAyLjJMMzI3LjMgME01ODEuNiAwTDU4MS4zIDRMNTgxLjEgOEw1ODAuNyAxMkw1ODAgMTZMNTgwIDE2TDU3OC44IDIwTDU3Ni42IDI0TDU3NiAyNC44TDU3Mi45IDI4TDU3MiAyOC43TDU2OCAzMUw1NjUuOSAzMkw1NjQgMzIuN0w1NjAgMzMuOEw1NTYgMzQuOEw1NTIgMzUuN0w1NTEgMzZMNTQ4IDM2LjdMNTQ0IDM3LjhMNTQwIDM5LjFMNTM3LjggNDBMNTM2IDQwLjdMNTMyIDQyLjRMNTI4LjkgNDRMNTI4IDQ0LjRMNTI0IDQ2LjZMNTIxLjUgNDhMNTIwIDQ4LjlMNTE2IDUxLjFMNTE0LjMgNTJMNTEyIDUzLjJMNTA4IDU1LjFMNTA1LjggNTZMNTA0IDU2LjdMNTAwIDU4LjJMNDk2IDU5LjRMNDkzLjggNjBMNDkyIDYwLjZMNDg4IDYxLjlMNDg0IDYzLjNMNDgyLjQgNjRMNDgwIDY1LjNMNDc2IDY4TDQ3NiA2OEw0NzIuNCA3Mkw0NzIgNzIuNkw0NzAuMiA3Nkw0NjkgODBMNDY4LjYgODRMNDY5LjEgODhMNDcwLjYgOTJMNDcyIDk0LjJMNDczLjMgOTZMNDc2IDk4LjZMNDc3LjYgMTAwTDQ4MCAxMDEuN0w0ODMuMyAxMDRMNDg0IDEwNC40TDQ4OCAxMDYuOEw0ODkuOSAxMDhMNDkyIDEwOS4yTDQ5NiAxMTEuNEw0OTcuMSAxMTJMNTAwIDExMy41TDUwNCAxMTUuNEw1MDUuNSAxMTZMNTA4IDExN0w1MTIgMTE4LjRMNTE2IDExOS40TDUyMCAxMTkuOUw1MjIuMyAxMjBMNTI0IDEyMEw1MjQuNSAxMjBMNTI4IDExOS43TDUzMiAxMTlMNTM2IDExOEw1NDAgMTE2LjhMNTQyLjggMTE2TDU0NCAxMTUuN0w1NDggMTE0LjZMNTUyIDExMy42TDU1NiAxMTIuNkw1NTguNiAxMTJMNTYwIDExMS43TDU2NCAxMTAuOUw1NjggMTEwLjFMNTcyIDEwOS40TDU3NiAxMDguN0w1ODAgMTA4TDU4MC4xIDEwOEw1ODQgMTA3LjNMNTg4IDEwNi41TDU5MiAxMDUuN0w1OTYgMTA0LjZMNTk4LjIgMTA0TDYwMCAxMDMuNEw2MDQgMTAyLjJMNjA4IDEwMUw2MTIgMTAwLjNMNjE2IDEwMC45TDYyMCAxMDMuMkw2MjAuOCAxMDRMNjI0IDEwNi42TDYyNS41IDEwOEw2MjggMTA5LjhMNjMxLjMgMTEyTDYzMiAxMTIuM0w2MzYgMTE0LjJMNjQwIDExNS40TDY0My4yIDExNkw2NDQgMTE2LjFMNjQ4IDExNi4zTDY1MiAxMTYuMkw2NTQuMiAxMTZMNjU2IDExNS44TDY2MCAxMTUuM0w2NjQgMTE0LjhMNjY4IDExNC4zTDY3MiAxMTMuOUw2NzYgMTEzLjhMNjgwIDExMy45TDY4NCAxMTQuNkw2ODcuNyAxMTZMNjg4IDExNi4xTDY5MiAxMTguN0w2OTMuNCAxMjBMNjk2IDEyMi44TDY5Ni45IDEyNEw2OTkuNyAxMjhMNzAwIDEyOC41TDcwMi4xIDEzMkw3MDQgMTM1LjJMNzA0LjUgMTM2TDcwNi43IDE0MEw3MDggMTQyLjFMNzA5LjEgMTQ0TDcxMS42IDE0OEw3MTIgMTQ4LjVMNzE0LjUgMTUyTDcxNiAxNTMuOEw3MTggMTU2TDcyMCAxNTcuOUw3MjIuNSAxNjBMNzI0IDE2MUw3MjggMTYzLjNMNzI5LjUgMTY0TDczMiAxNjVMNzM2IDE2Ni4xTDc0MCAxNjYuOEw3NDQgMTY3LjJMNzQ4IDE2Ny40TDc1MiAxNjcuNEw3NTYgMTY3LjNMNzYwIDE2Ny4xTDc2NCAxNjYuOEw3NjggMTY2LjVMNzcyIDE2Ni4yTDc3NiAxNjUuOEw3ODAgMTY1LjJMNzg0IDE2NC4yTDc4NC42IDE2NEw3ODggMTYxLjlMNzg5LjcgMTYwTDc5MC44IDE1Nkw3OTAuOCAxNTJMNzkwLjUgMTQ4TDc5MCAxNDRMNzg5LjUgMTQwTDc4OSAxMzZMNzg4LjYgMTMyTDc4OC4yIDEyOEw3ODggMTI1LjVMNzg3LjkgMTI0TDc4Ny40IDEyMEw3ODYuOCAxMTZMNzg2IDExMkw3ODQuOSAxMDhMNzg0IDEwNS43TDc4My4zIDEwNEw3ODEuMyAxMDBMNzgwIDk3LjdMNzc4LjkgOTZMNzc2LjMgOTJMNzc2IDkxLjVMNzczLjYgODhMNzcyIDg1LjZMNzcwLjkgODRMNzY4LjMgODBMNzY4IDc5LjVMNzY1LjggNzZMNzY0IDcyLjhMNzYzLjUgNzJMNzYxLjIgNjhMNzYwIDY1LjhMNzU4LjkgNjRMNzU2LjUgNjBMNzU2IDU5LjJMNzUzLjYgNTZMNzUyIDU0TDc0OS45IDUyTDc0OCA1MC4zTDc0NC40IDQ4TDc0NCA0Ny43TDc0MCA0NS45TDczNiA0NC45TDczMiA0NC40TDcyOCA0NC4zTDcyNCA0NC40TDcyMCA0NC42TDcxNiA0NC43TDcxMiA0NC40TDcxMC4zIDQ0TDcwOCA0Mi45TDcwNS4zIDQwTDcwNS4xIDM2TDcwNi43IDMyTDcwOCAzMC4xTDcwOS42IDI4TDcxMiAyNS42TDcxMy42IDI0TDcxNiAyMi4yTDcxOC43IDIwTDcyMCAxOS4xTDcyMy45IDE2TDcyNCAxNS45TDcyOCAxMi4yTDcyOC4xIDEyTDczMS4yIDhMNzMyIDYuOEw3MzMuNCA0TDczNC45IDBNNjIyLjkgMzJMNjI0IDMxLjRMNjI4IDMwLjRMNjMyIDMwLjVMNjM2IDMxLjRMNjM3LjMgMzJMNjQwIDMzLjNMNjQ0IDM1LjlMNjQ0LjEgMzZMNjQ3LjkgNDBMNjQ4IDQwLjFMNjUwIDQ0TDY1MC41IDQ4TDY0OS43IDUyTDY0OCA1NS40TDY0Ny43IDU2TDY0NC44IDYwTDY0NCA2MC45TDY0MS4xIDY0TDY0MCA2NS4yTDYzNyA2OEw2MzYgNjguOUw2MzIuMiA3Mkw2MzIgNzIuMkw2MjggNzQuN0w2MjQuNCA3Nkw2MjQgNzYuMkw2MjMgNzZMNjIwIDc1LjRMNjE3LjMgNzJMNjE2IDY5LjhMNjE1LjQgNjhMNjE0LjQgNjRMNjEzLjcgNjBMNjEzLjMgNTZMNjEzLjMgNTJMNjEzLjcgNDhMNjE0LjUgNDRMNjE1LjkgNDBMNjE2IDM5LjhMNjE4LjMgMzZMNjIwIDM0LjFMNjIyLjkgMzJNNzQ1LjggNTU2TDc0NS4zIDU1Mkw3NDUgNTQ4TDc0NC42IDU0NEw3NDQuMyA1NDBMNzQ0IDUzNkw3NDQgNTM1LjlMNzQzLjggNTMyTDc0My41IDUyOEw3NDMuMyA1MjRMNzQyLjkgNTIwTDc0Mi41IDUxNkw3NDEuOCA1MTJMNzQwLjcgNTA4TDc0MCA1MDZMNzM5LjMgNTA0TDczNy41IDUwMEw3MzYgNDk3LjZMNzM1IDQ5Nkw3MzIgNDkyLjNMNzMxLjggNDkyTDcyOCA0ODguNEw3MjcuNiA0ODhMNzI0IDQ4NS4yTDcyMi4zIDQ4NEw3MjAgNDgyLjVMNzE2IDQ4MC4xTDcxNS45IDQ4MEw3MTIgNDc3LjhMNzA4LjkgNDc2TDcwOCA0NzUuNUw3MDQgNDczLjJMNzAyIDQ3Mkw3MDAgNDcwLjhMNjk2IDQ2OC4xTDY5NS44IDQ2OEw2OTIgNDY1LjFMNjkwLjcgNDY0TDY4OCA0NjEuNEw2ODYuNyA0NjBMNjg0IDQ1Ni43TDY4My41IDQ1Nkw2ODEgNDUyTDY4MCA0NTBMNjc5IDQ0OEw2NzcuNiA0NDRMNjc2LjYgNDQwTDY3NiA0MzYuMUw2NzYgNDM2TDY3NS44IDQzMkw2NzYgNDI5LjhMNjc2LjEgNDI4TDY3Ni45IDQyNEw2NzguMiA0MjBMNjgwIDQxNkw2ODAgNDE1LjlMNjgyLjMgNDEyTDY4NCA0MDkuNkw2ODUuMSA0MDhMNjg4IDQwNC4yTDY4OC4xIDQwNEw2OTEuMSA0MDBMNjkyIDM5OC43TDY5My43IDM5Nkw2OTYgMzkyLjNMNjk2LjIgMzkyTDY5OC4yIDM4OEw3MDAgMzg0LjNMNzAwLjEgMzg0TDcwMS44IDM4MEw3MDMuNCAzNzZMNzA0IDM3NC40TDcwNC45IDM3Mkw3MDYuNCAzNjhMNzA4IDM2NEw3MDggMzY0TDcwOS43IDM2MEw3MTEuNiAzNTZMNzEyIDM1NS4yTDcxMy44IDM1Mkw3MTYgMzQ4LjVMNzE2LjQgMzQ4TDcxOS42IDM0NEw3MjAgMzQzLjZMNzIzLjggMzQwTDcyNCAzMzkuOEw3MjggMzM2LjhMNzI5LjIgMzM2TDczMiAzMzQuM0w3MzYgMzMyLjFMNzM2LjMgMzMyTDc0MCAzMzAuMkw3NDQgMzI4LjNMNzQ0LjcgMzI4TDc0OCAzMjYuNUw3NTIgMzI0LjZMNzUzLjQgMzI0TDc1NiAzMjIuN0w3NjAgMzIwLjdMNzYxLjQgMzIwTDc2NCAzMTguN0w3NjggMzE2LjZMNzY5LjIgMzE2TDc3MiAzMTQuNkw3NzYgMzEyLjdMNzc3LjggMzEyTDc4MCAzMTFMNzg0IDMwOS42TDc4OCAzMDguNEw3ODkuOCAzMDhMNzkyIDMwNy41TDc5NiAzMDYuN0w4MDAgMzA2TDgwNCAzMDUuNEw4MDggMzA0LjhMODEyIDMwNC4xTDgxMi4zIDMwNEw4MTYgMzAzLjJMODIwIDMwMS45TDgyMy44IDMwMEw4MjQgMjk5LjlMODI4IDI5Ni44TDgyOC44IDI5Nkw4MzIgMjkyLjFMODMyLjEgMjkyTDgzNC43IDI4OEw4MzYgMjg1LjlMODM3LjEgMjg0TDgzOS4yIDI4MEw4NDAgMjc4LjVMODQxLjIgMjc2TDg0MyAyNzJMODQ0IDI2OS41TDg0NC42IDI2OEw4NDYgMjY0TDg0NyAyNjBMODQ3LjggMjU2TDg0OCAyNTQuMUw4NDguMyAyNTJMODQ4LjUgMjQ4TDg0OC42IDI0NEw4NDguNSAyNDBMODQ4LjIgMjM2TDg0OCAyMzMuOEw4NDcuOCAyMzJMODQ3LjIgMjI4TDg0Ni40IDIyNEw4NDUuMyAyMjBMODQ0IDIxNi40TDg0My44IDIxNkw4NDIgMjEyTDg0MCAyMDguM0w4MzkuOCAyMDhMODM3LjIgMjA0TDgzNiAyMDIuNEw4MzQuMSAyMDBMODMyIDE5Ny41TDgzMC43IDE5Nkw4MjggMTkzLjJMODI2LjggMTkyTDgyNCAxODkuMkw4MjIuOCAxODhMODIwIDE4NUw4MTkgMTg0TDgxNiAxODAuMUw4MTYgMTgwTDgxNC4yIDE3Nkw4MTQuMyAxNzJMODE2IDE3MEw4MTcuNyAxNjhMODIwIDE2Ni43TDgyNCAxNjQuMkw4MjQuMyAxNjRMODI4IDE2Mi4xTDgzMS40IDE2MEw4MzIgMTU5LjdMODM2IDE1Ny40TDgzOC4yIDE1Nkw4NDAgMTU1TDg0NCAxNTIuNkw4NDUgMTUyTDg0OCAxNTAuNEw4NTIgMTQ4LjRMODUyLjggMTQ4TDg1NiAxNDYuNUw4NjAgMTQ0LjdMODYxLjYgMTQ0TDg2NCAxNDNMODY4IDE0MUw4NjkuOCAxNDBMODcyIDEzOC44TDg3NiAxMzYuMUw4NzYuMSAxMzZMODgwIDEzMi41TDg4MC41IDEzMkw4ODMuOCAxMjhMODg0IDEyNy43TDg4Ni4yIDEyNEw4ODggMTIwLjNMODg4LjEgMTIwTDg4OS43IDExNkw4OTEgMTEyTDg5MiAxMDguOUw4OTIuMyAxMDhMODkzLjYgMTA0TDg5NC45IDEwMEw4OTYgOTYuOUw4OTYuMyA5Nkw4OTggOTJMODk5LjkgODhMOTAwIDg3LjdMOTAyLjMgODRMOTA0IDgxLjZNMCAxMTEuM0wwLjggMTEyTDQgMTE0LjJMNi44IDExNkw4IDExNi42TDEyIDExOC44TDE0LjIgMTIwTDE2IDEyMUwyMCAxMjMuMkwyMS40IDEyNEwyNCAxMjUuN0wyNy40IDEyOEwyOCAxMjguNUwzMiAxMzEuOUwzMi4xIDEzMkwzNS43IDEzNkwzNiAxMzYuNEwzOC40IDE0MEw0MCAxNDMuMkw0MC40IDE0NEw0MS45IDE0OEw0MyAxNTJMNDMuOSAxNTZMNDQgMTU2LjNMNDQuOCAxNjBMNDUuOSAxNjRMNDcuNCAxNjhMNDggMTY5LjFMNTAuMSAxNzJMNTIgMTczLjhMNTUuNiAxNzZMNTYgMTc2LjJMNjAgMTc3LjNMNjQgMTc3LjZMNjggMTc3LjNMNzIgMTc2LjVMNzMuMyAxNzZMNzYgMTc1TDgwIDE3My4xTDgxLjkgMTcyTDg0IDE3MC44TDg4IDE2OC40TDg4LjYgMTY4TDkyIDE2Ni4xTDk2IDE2NC4yTDk2LjQgMTY0TDEwMCAxNjIuOEwxMDQgMTYyLjFMMTA4IDE2MkwxMTIgMTYyLjVMMTE2IDE2My40TDExNy45IDE2NEwxMjAgMTY0LjdMMTI0IDE2Ni41TDEyNi43IDE2OEwxMjggMTY4LjhMMTMyIDE3MS42TDEzMi41IDE3MkwxMzYgMTc1LjFMMTM2LjkgMTc2TDE0MCAxNzkuNEwxNDAuNSAxODBMMTQzLjYgMTg0TDE0NCAxODQuNkwxNDYuMyAxODhMMTQ4IDE5MC41TDE0OSAxOTJMMTUxLjQgMTk2TDE1MiAxOTYuOUwxNTMuOCAyMDBMMTU2IDIwMy45TDE1NiAyMDRMMTU4LjMgMjA4TDE2MCAyMTEuMkwxNjAuNSAyMTJMMTYyLjggMjE2TDE2NCAyMTcuOUwxNjUuNCAyMjBMMTY4IDIyMy42TDE2OC4zIDIyNEwxNzEuOSAyMjhMMTcyIDIyOC4xTDE3NiAyMzEuNUwxNzYuNiAyMzJMMTgwIDIzNC4yTDE4MyAyMzZMMTg0IDIzNi41TDE4OCAyMzguNkwxOTEgMjQwTDE5MiAyNDAuNUwxOTYgMjQyLjNMMTk5LjYgMjQ0TDIwMCAyNDQuMkwyMDQgMjQ2LjJMMjA3LjUgMjQ4TDIwOCAyNDguM0wyMTIgMjUwLjVMMjE0LjYgMjUyTDIxNiAyNTIuOEwyMjAgMjU1LjJMMjIxLjQgMjU2TDIyNCAyNTcuNUwyMjggMjU5LjhMMjI4LjQgMjYwTDIzMiAyNjEuOUwyMzYgMjYzLjlMMjM2LjIgMjY0TDI0MCAyNjUuOEwyNDQgMjY3LjZMMjQ1IDI2OEwyNDggMjY5LjNMMjUyIDI3MS4xTDI1NCAyNzJMMjU2IDI3Mi45TDI2MCAyNzQuOUwyNjIuMiAyNzZMMjY0IDI3N0wyNjggMjc5LjNMMjY5LjIgMjgwTDI3MiAyODEuOUwyNzQuOCAyODRMMjc2IDI4NUwyNzkuMyAyODhMMjgwIDI4OC44TDI4Mi44IDI5MkwyODQgMjkzLjdMMjg1LjYgMjk2TDI4Ny45IDMwMEwyODggMzAwLjJMMjg5LjkgMzA0TDI5MS43IDMwOEwyOTIgMzA4LjlMMjkzLjMgMzEyTDI5NC45IDMxNkwyOTYgMzE5TDI5Ni40IDMyMEwyOTggMzI0TDI5OS4zIDMyOEwzMDAgMzMwLjJMMzAwLjYgMzMyTDMwMS44IDMzNkwzMDIuOCAzNDBMMzAzLjYgMzQ0TDMwNCAzNDYuOEwzMDQuMiAzNDhMMzA0LjggMzUyTDMwNS4yIDM1NkwzMDUuNSAzNjBMMzA1LjYgMzY0TDMwNS43IDM2OEwzMDUuNyAzNzJMMzA1LjcgMzc2TDMwNS42IDM4MEwzMDUuNSAzODRMMzA1LjMgMzg4TDMwNS4xIDM5MkwzMDQuOSAzOTZMMzA0LjcgNDAwTDMwNC41IDQwNEwzMDQuMyA0MDhMMzA0LjEgNDEyTDMwNCA0MTMuNUwzMDMuOCA0MTZMMzAzLjUgNDIwTDMwMy4yIDQyNEwzMDIuOCA0MjhMMzAyLjQgNDMyTDMwMS45IDQzNkwzMDEuMiA0NDBMMzAwLjIgNDQ0TDMwMCA0NDQuNUwyOTguOCA0NDhMMjk2LjkgNDUyTDI5NiA0NTMuNUwyOTQuNSA0NTZMMjkyIDQ1OS40TDI5MS41IDQ2MEwyODguMiA0NjRMMjg4IDQ2NC4yTDI4NC42IDQ2OEwyODQgNDY4LjZMMjgwLjkgNDcyTDI4MCA0NzNMMjc3LjMgNDc2TDI3NiA0NzcuNkwyNzQgNDgwTDI3MiA0ODIuNUwyNzAuOCA0ODRMMjY4IDQ4OEwyNjggNDg4TDI2NS4zIDQ5MkwyNjQgNDk0LjFMMjYyLjcgNDk2TDI2MCA1MDBMMjYwIDUwMEwyNTYuOCA1MDRMMjU2IDUwNC45TDI1Mi44IDUwOEwyNTIgNTA4LjdMMjQ4IDUxMS41TDI0Ny4xIDUxMkwyNDQgNTEzLjZMMjQwIDUxNS4xTDIzNy4zIDUxNkwyMzYgNTE2LjRMMjMyIDUxNy43TDIyOCA1MTkuNEwyMjYuOCA1MjBMMjI0IDUyMS43TDIyMS4zIDUyNEwyMjAgNTI1LjJMMjE3LjggNTI4TDIxNiA1MzAuOEwyMTUuNCA1MzJMMjEzLjUgNTM2TDIxMiA1NDBMMjEyIDU0MC4xTDIxMC44IDU0NEwyMDkuOCA1NDhMMjA4LjkgNTUyTDIwOCA1NTZNODc5LjIgNTU2TDg3Ny43IDU1Mkw4NzYuNCA1NDhMODc2IDU0Ni40TDg3NS4zIDU0NEw4NzQuMyA1NDBMODczLjggNTM2TDg3My42IDUzMkw4NzMuOCA1MjhMODc0LjQgNTI0TDg3NS4yIDUyMEw4NzYgNTE2LjdMODc2LjEgNTE2TDg3NyA1MTJMODc3LjkgNTA4TDg3OC42IDUwNEw4NzkuMSA1MDBMODc5LjUgNDk2TDg3OS44IDQ5Mkw4ODAgNDg4LjlMODgwIDQ4OEw4ODAuMiA0ODRMODgwLjIgNDgwTDg4MC4xIDQ3Nkw4ODAgNDczLjdMODc5LjkgNDcyTDg3OS40IDQ2OEw4NzguNiA0NjRMODc3LjQgNDYwTDg3NiA0NTYuOEw4NzUuNiA0NTZMODczLjMgNDUyTDg3MiA0NTAuM0w4NzAuMyA0NDhMODY4IDQ0NS41TDg2Ni42IDQ0NEw4NjQgNDQxLjVMODYyLjUgNDQwTDg2MCA0MzcuOEw4NTguMSA0MzZMODU2IDQzNC4xTDg1My44IDQzMkw4NTIgNDMwLjNMODQ5LjcgNDI4TDg0OCA0MjYuMkw4NDUuOSA0MjRMODQ0IDQyMkw4NDIuMSA0MjBMODQwIDQxNy44TDgzOC4zIDQxNkw4MzYgNDEzLjZMODM0LjQgNDEyTDgzMiA0MDkuM0w4MzAuOCA0MDhMODI4IDQwNC43TDgyNy41IDQwNEw4MjQuOCA0MDBMODI0IDM5OC42TDgyMi43IDM5Nkw4MjEuMyAzOTJMODIwLjUgMzg4TDgyMC4yIDM4NEw4MjAuMyAzODBMODIwLjcgMzc2TDgyMS41IDM3Mkw4MjIuNiAzNjhMODIzLjcgMzY0TDgyNCAzNjMuMkw4MjUuMSAzNjBMODI2LjUgMzU2TDgyNy44IDM1Mkw4MjggMzUxLjVMODI5LjIgMzQ4TDgzMC41IDM0NEw4MzEuNyAzNDBMODMyIDMzOS4xTDgzMyAzMzZMODM0LjQgMzMyTDgzNS45IDMyOEw4MzYgMzI3LjlMODM3LjggMzI0TDg0MCAzMjAuNEw4NDAuMyAzMjBMODQzLjggMzE2TDg0NCAzMTUuOEw4NDggMzEyLjVMODQ4LjYgMzEyTDg1MiAzMDkuNkw4NTQuNCAzMDhMODU2IDMwN0w4NjAgMzA0LjNMODYwLjMgMzA0TDg2NCAzMDEuM0w4NjUuNyAzMDBMODY4IDI5OC4yTDg3MC42IDI5Nkw4NzIgMjk0LjhMODc1LjIgMjkyTDg3NiAyOTEuM0w4NzkuNSAyODhMODgwIDI4Ny41TDg4My40IDI4NEw4ODQgMjgzLjRMODg3LjEgMjgwTDg4OCAyNzguOUw4OTAuNSAyNzZMODkyIDI3NEw4OTMuNiAyNzJMODk2IDI2OC41TDg5Ni40IDI2OEw4OTguOSAyNjRMOTAwIDI2Mkw5MDEuMyAyNjBMOTAzLjUgMjU2TDkwNCAyNTUuMU0zODcuOSA1NTZMMzg4IDU1NS44TDM4OS4xIDU1MkwzOTAuNCA1NDhMMzkxLjggNTQ0TDM5MiA1NDMuNkwzOTMuOCA1NDBMMzk2IDUzNi42TDM5Ni42IDUzNkw0MDAgNTMzTDQwMS45IDUzMkw0MDQgNTMxLjFMNDA4IDUzMC4yTDQxMiA1MzBMNDE2IDUzMC41TDQyMCA1MzEuN0w0MjAuNyA1MzJMNDI0IDUzMy43TDQyNy4zIDUzNkw0MjggNTM2LjZMNDMxLjQgNTQwTDQzMiA1NDAuN0w0MzQuNyA1NDRMNDM2IDU0NS42TDQzOCA1NDhMNDQwIDU1MC4zTDQ0MiA1NTJMNDQ0IDU1My42TDQ0OCA1NTUuNUw0NTAuNyA1NTZNNDU2LjcgNTU2TDQ2MCA1NTUuNUw0NjQgNTU0LjRMNDY4IDU1My4zTDQ3MiA1NTJMNDcyLjEgNTUyTDQ3NiA1NTAuOUw0ODAgNTQ5LjhMNDg0IDU0OC44TDQ4Ny42IDU0OEw0ODggNTQ3LjlMNDkyIDU0Ny4xTDQ5NiA1NDYuNEw1MDAgNTQ1LjdMNTA0IDU0NC45TDUwOCA1NDQuMUw1MDguNSA1NDRMNTEyIDU0My4zTDUxNiA1NDIuM0w1MjAgNTQxLjNMNTI0IDU0MC4yTDUyNC45IDU0MEw1MjggNTM5LjNMNTMyIDUzOC40TDUzNiA1MzcuN0w1NDAgNTM3LjNMNTQ0IDUzNy4yTDU0OCA1MzcuNkw1NTIgNTM4LjRMNTU2IDUzOS44TDU1Ni42IDU0MEw1NjAgNTQxLjhMNTYzLjMgNTQ0TDU2NCA1NDQuNkw1NjcuOSA1NDhMNTY4IDU0OC4xTDU3MiA1NTJMNTcyIDU1Mkw1NzYgNTU1LjdMNTc2LjQgNTU2IiBmaWxsPSJub25lIiBzdHJva2U9IiNmZmZmZmYiIHN0cm9rZS13aWR0aD0iMS4xIiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiIHN0cm9rZS1vcGFjaXR5PSIxIi8+PHBhdGggZD0iTTU0My4xIDUyTDU0NCA1MS43TDU0OCA1MC45TDU1MiA1MC40TDU1NiA1MC4zTDU2MCA1MC40TDU2NCA1MC42TDU2OCA1MS4xTDU3MiA1MS43TDU3My40IDUyTDU3NiA1Mi43TDU4MCA1NC4zTDU4Mi43IDU2TDU4NCA1Ny4yTDU4Ni4yIDYwTDU4OCA2My41TDU4OC4yIDY0TDU4OS4xIDY4TDU4OS40IDcyTDU4OC45IDc2TDU4OCA3OC44TDU4Ny42IDgwTDU4NS4xIDg0TDU4NCA4NS4zTDU4MSA4OEw1ODAgODguN0w1NzYgOTEuMUw1NzQgOTJMNTcyIDkyLjhMNTY4IDk0LjJMNTY0IDk1LjRMNTYxLjcgOTZMNTYwIDk2LjRMNTU2IDk3LjRMNTUyIDk4LjJMNTQ4IDk5TDU0NCA5OS44TDU0Mi45IDEwMEw1NDAgMTAwLjVMNTM2IDEwMS4xTDUzMiAxMDEuNUw1MjggMTAxLjhMNTI0IDEwMS42TDUyMCAxMDFMNTE2LjcgMTAwTDUxNiA5OS44TDUxMiA5Ny42TDUwOS43IDk2TDUwOCA5NC4zTDUwNiA5Mkw1MDQuMiA4OEw1MDQgODUuN0w1MDMuOSA4NEw1MDQgODMuNkw1MDUgODBMNTA3LjcgNzZMNTA4IDc1LjdMNTExLjcgNzJMNTEyIDcxLjhMNTE2IDY4LjVMNTE2LjUgNjhMNTIwIDY1LjNMNTIxLjYgNjRMNTI0IDYyLjJMNTI3IDYwTDUyOCA1OS4zTDUzMiA1Ni44TDUzMy40IDU2TDUzNiA1NC43TDU0MCA1M0w1NDMuMSA1Mk03MjMuMiA3Nkw3MjQgNzUuN0w3MjggNzQuOEw3MzIgNzQuN0w3MzYgNzUuOEw3MzYuNCA3Nkw3NDAgNzguNkw3NDEuMyA4MEw3NDQgODMuM0w3NDQuNSA4NEw3NDcgODhMNzQ4IDg5LjZMNzQ5LjQgOTJMNzUyIDk2TDc1MiA5Nkw3NTQuNyAxMDBMNzU2IDEwMS44TDc1Ny41IDEwNEw3NjAgMTA3LjRMNzYwLjQgMTA4TDc2Mi45IDExMkw3NjQgMTE0LjFMNzY0LjggMTE2TDc2Ni4xIDEyMEw3NjYuOCAxMjRMNzY2LjkgMTI4TDc2Ni40IDEzMkw3NjUuNSAxMzZMNzY0IDEzOS40TDc2My43IDE0MEw3NjAuNCAxNDRMNzYwIDE0NC40TDc1NiAxNDdMNzUzLjggMTQ4TDc1MiAxNDguNkw3NDggMTQ5LjRMNzQ0IDE0OS41TDc0MCAxNDguOUw3MzcuMyAxNDhMNzM2IDE0Ny41TDczMiAxNDQuOUw3MzEgMTQ0TDcyOCAxNDFMNzI3LjIgMTQwTDcyNC41IDEzNkw3MjQgMTM1LjFMNzIyLjQgMTMyTDcyMC42IDEyOEw3MjAgMTI2LjRMNzE5LjIgMTI0TDcxNy44IDEyMEw3MTYuNSAxMTZMNzE2IDExNC41TDcxNS4yIDExMkw3MTMuOSAxMDhMNzEyLjUgMTA0TDcxMiAxMDIuNUw3MTEuMiAxMDBMNzEwLjIgOTZMNzA5LjggOTJMNzEwLjMgODhMNzEyIDg0LjZMNzEyLjQgODRMNzE2IDgwLjJMNzE2LjIgODBMNzIwIDc3LjZMNzIzLjIgNzZNOTA0IDIwOS40TDkwMCAyMTAuNUw4OTYgMjExLjVMODkyLjcgMjEyTDg5MiAyMTIuMUw4ODggMjEyLjFMODg3LjQgMjEyTDg4NCAyMTAuOUw4ODEgMjA4TDg4MCAyMDYuN0w4NzguNiAyMDRMODc2LjcgMjAwTDg3NiAxOTguNUw4NzUgMTk2TDg3My4yIDE5Mkw4NzIgMTg5LjNMODcxLjQgMTg4TDg2OS42IDE4NEw4NjguMSAxODBMODY4IDE3OS4zTDg2Ny4zIDE3Nkw4NjcuNSAxNzJMODY4IDE3MC40TDg2OC44IDE2OEw4NzEuNiAxNjRMODcyIDE2My42TDg3NS43IDE2MEw4NzYgMTU5LjhMODgwIDE1Ni42TDg4MC44IDE1Nkw4ODQgMTUzLjZMODg1LjkgMTUyTDg4OCAxNTAuM0w4OTAuMyAxNDhMODkyIDE0Ni4zTDg5My45IDE0NEw4OTYgMTQxTDg5Ni42IDE0MEw4OTguNyAxMzZMOTAwIDEzM0w5MDAuNCAxMzJMOTAxLjggMTI4TDkwMyAxMjRMOTA0IDEyMC42TTAgMTM0LjlMNCAxMzUuOEw0LjYgMTM2TDggMTM3LjNMMTIgMTM5LjNMMTMuMSAxNDBMMTYgMTQyLjRMMTcuNSAxNDRMMjAgMTQ3LjVMMjAuMyAxNDhMMjEuOSAxNTJMMjIuOSAxNTZMMjMuNSAxNjBMMjMuOCAxNjRMMjQgMTY2LjFMMjQuMSAxNjhMMjQuNiAxNzJMMjUuNCAxNzZMMjcgMTgwTDI4IDE4MS43TDI5LjUgMTg0TDMyIDE4Ni43TDMzLjQgMTg4TDM2IDE4OS45TDM5LjMgMTkyTDQwIDE5Mi40TDQ0IDE5NC4yTDQ4IDE5NS44TDQ4LjcgMTk2TDUyIDE5N0w1NiAxOTcuOUw2MCAxOTguN0w2NCAxOTkuMkw2OCAxOTkuNEw3MiAxOTkuM0w3NiAxOTguOUw4MCAxOTguMUw4NCAxOTYuOUw4Ni40IDE5Nkw4OCAxOTUuNEw5MiAxOTMuNkw5NS41IDE5Mkw5NiAxOTEuOEwxMDAgMTkwLjFMMTA0IDE4OC43TDEwNy4xIDE4OEwxMDggMTg3LjhMMTEyIDE4Ny40TDExNiAxODcuNkwxMTggMTg4TDEyMCAxODguNEwxMjQgMTg5LjdMMTI4IDE5MS43TDEyOC41IDE5MkwxMzIgMTk0LjRMMTMzLjkgMTk2TDEzNiAxOTcuOUwxMzggMjAwTDE0MCAyMDIuMkwxNDEuNCAyMDRMMTQ0IDIwNy41TDE0NC4zIDIwOEwxNDYuOSAyMTJMMTQ4IDIxMy45TDE0OS4yIDIxNkwxNTEuNSAyMjBMMTUyIDIyMUwxNTMuNiAyMjRMMTU1LjkgMjI4TDE1NiAyMjguMkwxNTguMyAyMzJMMTYwIDIzNC43TDE2MSAyMzZMMTY0IDIzOS41TDE2NC41IDI0MEwxNjggMjQzTDE2OS42IDI0NEwxNzIgMjQ1LjRMMTc2IDI0Ny4xTDE3OC40IDI0OEwxODAgMjQ4LjZMMTg0IDI0OS45TDE4OCAyNTEuMUwxOTAuNiAyNTJMMTkyIDI1Mi40TDE5NiAyNTMuOUwyMDAgMjU1LjRMMjAxLjMgMjU2TDIwNCAyNTcuMkwyMDggMjU5LjFMMjA5LjcgMjYwTDIxMiAyNjEuMkwyMTYgMjYzLjNMMjE3LjMgMjY0TDIyMCAyNjUuNUwyMjQgMjY3LjZMMjI0LjcgMjY4TDIyOCAyNjkuN0wyMzIgMjcxLjdMMjMyLjcgMjcyTDIzNiAyNzMuNUwyNDAgMjc1LjNMMjQxLjYgMjc2TDI0NCAyNzcuMUwyNDggMjc4LjhMMjUwLjUgMjgwTDI1MiAyODAuN0wyNTYgMjgyLjhMMjU4LjEgMjg0TDI2MCAyODUuMkwyNjQgMjg3LjhMMjY0LjMgMjg4TDI2OCAyOTEuMUwyNjkgMjkyTDI3MiAyOTUuMkwyNzIuNyAyOTZMMjc1LjYgMzAwTDI3NiAzMDAuN0wyNzcuOCAzMDRMMjc5LjcgMzA4TDI4MCAzMDguNkwyODEuNCAzMTJMMjgyLjkgMzE2TDI4NCAzMTkuMUwyODQuMyAzMjBMMjg1LjcgMzI0TDI4NyAzMjhMMjg4IDMzMS40TDI4OC4yIDMzMkwyODkuMyAzMzZMMjkwLjIgMzQwTDI5MSAzNDRMMjkxLjYgMzQ4TDI5MiAzNTAuOUwyOTIuMSAzNTJMMjkyLjUgMzU2TDI5Mi43IDM2MEwyOTIuNyAzNjRMMjkyLjYgMzY4TDI5Mi4zIDM3MkwyOTIgMzc1LjNMMjkxLjkgMzc2TDI5MS40IDM4MEwyOTAuOCAzODRMMjkwLjIgMzg4TDI4OS42IDM5MkwyODkgMzk2TDI4OC41IDQwMEwyODguMSA0MDRMMjg4IDQwNC42TDI4Ny43IDQwOEwyODcuNCA0MTJMMjg3LjEgNDE2TDI4Ni44IDQyMEwyODYuNiA0MjRMMjg2LjMgNDI4TDI4NS45IDQzMkwyODUuNCA0MzZMMjg0LjYgNDQwTDI4NCA0NDEuOUwyODMuMyA0NDRMMjgxLjYgNDQ4TDI4MCA0NTAuOEwyNzkuMyA0NTJMMjc2LjQgNDU2TDI3NiA0NTYuNUwyNzIuOCA0NjBMMjcyIDQ2MC45TDI2OC43IDQ2NEwyNjggNDY0LjdMMjY0LjEgNDY4TDI2NCA0NjguMUwyNjAgNDcxLjJMMjU4LjcgNDcyTDI1NiA0NzRMMjUyLjcgNDc2TDI1MiA0NzYuNkwyNDggNDc4LjhMMjQ0LjggNDgwTDI0NCA0ODAuM0wyNDAgNDgxTDIzNiA0ODAuN0wyMzMuNCA0ODBMMjMyIDQ3OS42TDIyOCA0NzguM0wyMjQgNDc3LjZMMjIwIDQ3OC4zTDIxNy43IDQ4MEwyMTYgNDgyLjRMMjE1LjQgNDg0TDIxNC40IDQ4OEwyMTMuNCA0OTJMMjEyLjEgNDk2TDIxMiA0OTYuMUwyMTAuNyA1MDBMMjA5LjEgNTA0TDIwOCA1MDYuMkwyMDcuMyA1MDhMMjA1LjcgNTEyTDIwNCA1MTZMMjA0IDUxNkwyMDIuNSA1MjBMMjAxLjEgNTI0TDIwMCA1MjcuMUwxOTkuNyA1MjhMMTk4LjUgNTMyTDE5Ny4zIDUzNkwxOTYuMyA1NDBMMTk2IDU0MUwxOTUuMyA1NDRMMTk0LjQgNTQ4TDE5My40IDU1MkwxOTIuNCA1NTZNODEyIDU1Nkw4MTIgNTUyTDgxMiA1NDhMODEyIDU0OEw4MTEuOSA1NDRMODExLjcgNTQwTDgxMSA1MzZMODA5LjkgNTMyTDgwOC4xIDUyOEw4MDggNTI3LjhMODA1LjkgNTI0TDgwNCA1MjEuNUw4MDIuOCA1MjBMODAwIDUxNy4xTDc5OC44IDUxNkw3OTYgNTEzLjlMNzkzLjQgNTEyTDc5MiA1MTEuMkw3ODggNTA4LjlMNzg2LjMgNTA4TDc4NCA1MDYuOUw3ODAgNTA0LjlMNzc4LjMgNTA0TDc3NiA1MDIuOEw3NzIgNTAwLjZMNzcwLjkgNTAwTDc2OCA0OTguMkw3NjQuOSA0OTZMNzY0IDQ5NS4zTDc2MCA0OTJMNzYwIDQ5Mkw3NTYgNDg4LjRMNzU1LjYgNDg4TDc1MiA0ODQuOEw3NTEgNDg0TDc0OCA0ODEuNkw3NDUuNyA0ODBMNzQ0IDQ3OC45TDc0MCA0NzYuNkw3MzguOSA0NzZMNzM2IDQ3NC41TDczMiA0NzIuN0w3MzAuNiA0NzJMNzI4IDQ3MC45TDcyNCA0NjlMNzIxLjkgNDY4TDcyMCA0NjcuMUw3MTYgNDY1TDcxNC4yIDQ2NEw3MTIgNDYyLjdMNzA4IDQ2MC4xTDcwNy44IDQ2MEw3MDQgNDU3TDcwMi44IDQ1Nkw3MDAgNDUzTDY5OS4yIDQ1Mkw2OTYuNiA0NDhMNjk2IDQ0Ni41TDY5NSA0NDRMNjk0LjEgNDQwTDY5NCA0MzZMNjk0LjUgNDMyTDY5NS43IDQyOEw2OTYgNDI3LjJMNjk3LjMgNDI0TDY5OS40IDQyMEw3MDAgNDE4LjlMNzAxLjUgNDE2TDcwMy42IDQxMkw3MDQgNDExLjFMNzA1LjQgNDA4TDcwNy4xIDQwNEw3MDggNDAxLjZMNzA4LjYgNDAwTDcxMCAzOTZMNzExLjMgMzkyTDcxMiAzOTAuMUw3MTIuNyAzODhMNzE0IDM4NEw3MTUuMyAzODBMNzE2IDM3OEw3MTYuNyAzNzZMNzE4LjIgMzcyTDcxOS43IDM2OEw3MjAgMzY3LjNMNzIxLjUgMzY0TDcyMy42IDM2MEw3MjQgMzU5LjNMNzI2LjIgMzU2TDcyOCAzNTMuN0w3MjkuNiAzNTJMNzMyIDM0OS43TDczNC4xIDM0OEw3MzYgMzQ2LjdMNzQwIDM0NC4yTDc0MC40IDM0NEw3NDQgMzQyLjJMNzQ4IDM0MC4zTDc0OC43IDM0MEw3NTIgMzM4LjZMNzU2IDMzNi44TDc1Ny43IDMzNkw3NjAgMzM0LjlMNzY0IDMzM0w3NjYgMzMyTDc2OCAzMzFMNzcyIDMyOUw3NzQuMSAzMjhMNzc2IDMyNy4xTDc4MCAzMjUuNEw3ODMuNyAzMjRMNzg0IDMyMy45TDc4OCAzMjIuN0w3OTIgMzIxLjlMNzk2IDMyMS41TDgwMCAzMjEuNkw4MDQgMzIyLjFMODA4IDMyMy40TDgwOS4xIDMyNEw4MTIgMzI2LjJMODEzLjYgMzI4TDgxNS42IDMzMkw4MTYgMzMzLjZMODE2LjUgMzM2TDgxNi43IDM0MEw4MTYuNSAzNDRMODE2IDM0Ny40TDgxNS45IDM0OEw4MTUgMzUyTDgxNCAzNTZMODEyLjcgMzYwTDgxMiAzNjIuM0w4MTEuNSAzNjRMODEwLjIgMzY4TDgwOC45IDM3Mkw4MDggMzc1LjVMODA3LjkgMzc2TDgwNyAzODBMODA2LjMgMzg0TDgwNS44IDM4OEw4MDUuNyAzOTJMODA1LjggMzk2TDgwNi4zIDQwMEw4MDcuMyA0MDRMODA4IDQwNS43TDgwOSA0MDhMODExLjcgNDEyTDgxMiA0MTIuNEw4MTUuNCA0MTZMODE2IDQxNi42TDgxOS44IDQyMEw4MjAgNDIwLjFMODI0IDQyMy42TDgyNC41IDQyNEw4MjggNDI3LjJMODI4LjggNDI4TDgzMiA0MzEuMUw4MzIuOSA0MzJMODM2IDQzNS4zTDgzNi42IDQzNkw4NDAgNDM5LjlMODQwLjEgNDQwTDg0My40IDQ0NEw4NDQgNDQ0LjlMODQ2LjQgNDQ4TDg0OCA0NTAuM0w4NDkuMyA0NTJMODUxLjkgNDU2TDg1MiA0NTYuMUw4NTQuNCA0NjBMODU2IDQ2Mi45TDg1Ni42IDQ2NEw4NTguNCA0NjhMODU5LjkgNDcyTDg2MCA0NzIuM0w4NjEgNDc2TDg2MS43IDQ4MEw4NjIuMSA0ODRMODYyLjMgNDg4TDg2Mi4xIDQ5Mkw4NjEuNiA0OTZMODYwLjcgNTAwTDg2MCA1MDIuMkw4NTkuMyA1MDRMODU3LjQgNTA4TDg1NiA1MTAuNkw4NTUuMSA1MTJMODUyLjUgNTE2TDg1MiA1MTYuN0w4NDkuNiA1MjBMODQ4IDUyMi41TDg0Ni45IDUyNEw4NDQuNiA1MjhMODQ0IDUyOS44TDg0My4xIDUzMkw4NDIuMyA1MzZMODQyLjIgNTQwTDg0Mi43IDU0NEw4NDMuOCA1NDhMODQ0IDU0OC43TDg0NS4yIDU1Mkw4NDcuNCA1NTZNODAuNCAzNTZMODQgMzU1LjNMODggMzU1LjVMODkuMyAzNTZMOTIgMzU3LjVMOTQuMyAzNjBMOTYgMzYzLjJMOTYuMyAzNjRMOTcuMyAzNjhMOTcuNyAzNzJMOTcuNyAzNzZMOTcuMiAzODBMOTYgMzgzLjhMOTUuOSAzODRMOTIuOCAzODhMOTIgMzg4LjdMODggMzkwLjRMODQgMzkxTDgwIDM5MC43TDc2IDM5MEw3MiAzODguOUw2OS40IDM4OEw2OCAzODcuNEw2NCAzODVMNjIuNiAzODRMNjAgMzgwLjNMNTkuOSAzODBMNTkuNyAzNzZMNjAgMzc1LjRMNjEuNCAzNzJMNjQgMzY4LjNMNjQuMiAzNjhMNjcuOSAzNjRMNjggMzYzLjlMNzIgMzYwLjZMNzIuOCAzNjBMNzYgMzU4TDgwIDM1Ni4xTDgwLjQgMzU2TTAgNDgxLjhMMC42IDQ4NEwyIDQ4OEwzLjYgNDkyTDQgNDkyLjlMNS45IDQ5Nkw4IDQ5OS4zTDguNiA1MDBMMTIgNTAzLjdMMTIuNSA1MDRMMTYgNTA2LjdMMTkgNTA4TDIwIDUwOC42TDI0IDUwOUwyNy4xIDUwOEwyOCA1MDcuN0wzMiA1MDQuN0wzMi42IDUwNEwzNS44IDUwMEwzNiA0OTkuOEwzOC41IDQ5Nkw0MCA0OTMuN0w0MS4xIDQ5Mkw0My43IDQ4OEw0NCA0ODcuNkw0Ni43IDQ4NEw0OCA0ODIuNEw1MC40IDQ4MEw1MiA0NzguNkw1NS44IDQ3Nkw1NiA0NzUuOUw2MCA0NzQuNEw2NCA0NzRMNjggNDc0LjVMNzIgNDc1LjlMNzIuMyA0NzZMNzYgNDc4LjZMNzcuNyA0ODBMODAgNDgzLjFMODAuNiA0ODRMODIuMyA0ODhMODMuMiA0OTJMODMuOCA0OTZMODQgNDk4LjlMODQuMSA1MDBMODQuMyA1MDRMODQuNCA1MDhMODQuNCA1MTJMODQuMSA1MTZMODQgNTE2LjhMODMuNSA1MjBMODIuNCA1MjRMODAuNyA1MjhMODAgNTI5LjJMNzcuOSA1MzJMNzYgNTM0TDczLjMgNTM2TDcyIDUzNi44TDY4IDUzOC4xTDY0IDUzOC41TDYwIDUzNy45TDU2IDUzNi42TDU0LjUgNTM2TDUyIDUzNC44TDQ4IDUzMi45TDQ1LjggNTMyTDQ0IDUzMS4xTDQwIDUyOS42TDM2IDUyOC43TDMyIDUyOC41TDI4IDUyOS4yTDI0IDUzMS40TDIzLjQgNTMyTDIwIDUzNC45TDE5LjIgNTM2TDE2IDU0MEwxNiA1NDBMMTMuNiA1NDRMMTIgNTQ3LjFMMTEuNiA1NDhMMTAuMiA1NTJMOS4yIDU1Nk01MTMuNCA1NTZMNTE2IDU1NS4zTDUyMCA1NTQuMkw1MjQgNTUzLjJMNTI4IDU1Mi40TDUzMS40IDU1Mkw1MzIgNTUxLjlMNTM2IDU1MS45TDUzNi45IDU1Mkw1NDAgNTUyLjVMNTQ0IDU1My44TDU0Ny43IDU1NiIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjZmZmZmZmIiBzdHJva2Utd2lkdGg9IjEuMSIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIiBzdHJva2Utb3BhY2l0eT0iMSIvPjxwYXRoIGQ9Ik0wIDE5MC4xTDMuNyAxOTJMNCAxOTIuMUw4IDE5NC4xTDExLjMgMTk2TDEyIDE5Ni4zTDE2IDE5OC40TDE4LjggMjAwTDIwIDIwMC42TDI0IDIwMi43TDI2LjUgMjA0TDI4IDIwNC44TDMyIDIwNi43TDM0LjkgMjA4TDM2IDIwOC41TDQwIDIxMC4yTDQ0IDIxMS44TDQ0LjUgMjEyTDQ4IDIxMy40TDUyIDIxNC45TDU1IDIxNkw1NiAyMTYuNEw2MCAyMTcuOEw2NCAyMTkuMUw2Ny4yIDIyMEw2OCAyMjAuMkw3MiAyMjEuMkw3NiAyMjJMODAgMjIyLjVMODQgMjIyLjdMODggMjIyLjVMOTIgMjIyTDk2IDIyMUw5OC43IDIyMEwxMDAgMjE5LjVMMTA0IDIxNy45TDEwOCAyMTYuMkwxMDguNSAyMTZMMTEyIDIxNC44TDExNiAyMTMuOUwxMjAgMjEzLjdMMTI0IDIxNC40TDEyNy43IDIxNkwxMjggMjE2LjFMMTMyIDIxOS4yTDEzMi43IDIyMEwxMzYgMjI0TDEzNiAyMjRMMTM4LjIgMjI4TDE0MCAyMzEuOEwxNDAuMSAyMzJMMTQxLjMgMjM2TDE0Mi4yIDI0MEwxNDIuOCAyNDRMMTQyLjkgMjQ4TDE0Mi43IDI1MkwxNDIuMyAyNTZMMTQxLjggMjYwTDE0MS4yIDI2NEwxNDAuNiAyNjhMMTQwLjMgMjcyTDE0MC4yIDI3NkwxNDAuNSAyODBMMTQxIDI4NEwxNDEuNyAyODhMMTQyLjQgMjkyTDE0MyAyOTZMMTQzLjYgMzAwTDE0NCAzMDMuN0wxNDUuNSAzMDBMMTQ4IDI5OC4zTDE0OC43IDI5NkwxNTAuNSAyOTJMMTUyIDI4OS42TDE1Mi42IDI4OEwxNTQuNSAyODRMMTU2IDI4MS43TDE1Ni45IDI4MEwxNjAgMjc2TDE2MCAyNzZMMTY0IDI3MkwxNjQgMjcyTDE2OCAyNjkuMkwxNzAuMSAyNjhMMTcyIDI2Ny4yTDE3NiAyNjUuOUwxODAgMjY1LjJMMTg0IDI2NC45TDE4OCAyNjUuMUwxOTIgMjY1LjZMMTk2IDI2Ni40TDIwMCAyNjcuNkwyMDEuMSAyNjhMMjA0IDI2OS4xTDIwOCAyNzAuOEwyMTAuNiAyNzJMMjEyIDI3Mi42TDIxNiAyNzQuN0wyMTguNiAyNzZMMjIwIDI3Ni43TDIyNCAyNzguOEwyMjYuNCAyODBMMjI4IDI4MC45TDIzMiAyODIuOUwyMzQuNSAyODRMMjM2IDI4NC44TDI0MCAyODYuN0wyNDIuOCAyODhMMjQ0IDI4OC42TDI0OCAyOTAuN0wyNTAuMiAyOTJMMjUyIDI5My4xTDI1NiAyOTUuOUwyNTYuMSAyOTZMMjYwIDI5OS40TDI2MC42IDMwMEwyNjQgMzAzLjlMMjY0LjEgMzA0TDI2Ni44IDMwOEwyNjggMzEwTDI2OS4xIDMxMkwyNzEgMzE2TDI3MiAzMTguMUwyNzIuOCAzMjBMMjc0LjQgMzI0TDI3NS45IDMyOEwyNzYgMzI4LjNMMjc3LjIgMzMyTDI3OC40IDMzNkwyNzkuNSAzNDBMMjgwIDM0Mi41TDI4MC4zIDM0NEwyODAuOSAzNDhMMjgxLjMgMzUyTDI4MS42IDM1NkwyODEuNSAzNjBMMjgxLjMgMzY0TDI4MC45IDM2OEwyODAuMiAzNzJMMjgwIDM3M0wyNzkuMyAzNzZMMjc4LjMgMzgwTDI3Ny4yIDM4NEwyNzYuMSAzODhMMjc2IDM4OC4yTDI3NC45IDM5MkwyNzMuOSAzOTZMMjczIDQwMEwyNzIuMSA0MDRMMjcyIDQwNC43TDI3MS40IDQwOEwyNzAuNiA0MTJMMjY5LjkgNDE2TDI2OS4yIDQyMEwyNjguMyA0MjRMMjY4IDQyNS4yTDI2Ny4yIDQyOEwyNjUuNyA0MzJMMjY0IDQzNS41TDI2My43IDQzNkwyNjAuMyA0NDBMMjYwIDQ0MC4zTDI1NiA0NDIuN0wyNTIgNDQzLjlMMjUxIDQ0NEwyNDggNDQ0LjNMMjQ0IDQ0NC4zTDI0MCA0NDQuMUwyMzguNyA0NDRMMjM2IDQ0My45TDIzMiA0NDMuOEwyMjggNDQzLjhMMjI0LjcgNDQ0TDIyNCA0NDRMMjIwIDQ0NC40TDIxNiA0NDQuOUwyMTIgNDQ1LjNMMjA4IDQ0NS43TDIwNCA0NDUuOUwyMDAgNDQ1LjlMMTk2IDQ0NS41TDE5MiA0NDQuNkwxOTAuMiA0NDRMMTg4IDQ0My4xTDE4NCA0NDAuOEwxODIuOSA0NDBMMTgwIDQzNy4yTDE3OC45IDQzNkwxNzYuNCA0MzJMMTc2IDQzMC45TDE3NC45IDQyOEwxNzQgNDI0TDE3My42IDQyMEwxNzMuNiA0MTZMMTczLjkgNDEyTDE3NC40IDQwOEwxNzQuOSA0MDRMMTc1LjYgNDAwTDE3NiAzOTdMMTc2LjEgMzk2TDE3Ni41IDM5MkwxNzYuNiAzODhMMTc2LjMgMzg0TDE3NiAzODIuNEwxNzUuNSAzODBMMTc0LjEgMzc2TDE3Mi40IDM3MkwxNzIgMzcxLjFMMTcwLjMgMzY4TDE2OCAzNjQuMUwxNjggMzY0TDE2NS4yIDM2MEwxNjQgMzU4LjJMMTYyLjMgMzU2TDE2MCAzNTIuNkwxNTkuNSAzNTJMMTU2LjcgMzQ4TDE1NiAzNDYuN0wxNTQuMiAzNDRMMTUyLjIgMzQwTDE1MiAzMzkuNEwxNTAuNCAzMzZMMTQ5IDMzMkwxNDggMzI4LjFMMTQ4IDMyOEwxNDYuOCAzMjRMMTQ1LjggMzIwTDE0NSAzMTZMMTQ0LjMgMzEyTDE0NCAzMDguN0wxNDAuOCAzMTJMMTQwIDMxMi4yTDEzNyAzMTZMMTM2IDMxNi43TDEzMi4zIDMyMEwxMzIgMzIwLjJMMTI4IDMyMi43TDEyNS4zIDMyNEwxMjQgMzI0LjVMMTIwIDMyNS43TDExNiAzMjYuNEwxMTIgMzI2LjlMMTA4IDMyNy4xTDEwNCAzMjcuM0wxMDAgMzI3LjVMOTYgMzI3LjhMOTMuNCAzMjhMOTIgMzI4LjFMODggMzI4LjZMODQgMzI5LjNMODAgMzMwLjNMNzYgMzMxLjZMNzUgMzMyTDcyIDMzMy40TDY4IDMzNS43TDY3LjYgMzM2TDY0IDMzOC43TDYyLjYgMzQwTDYwIDM0Mi40TDU4LjQgMzQ0TDU2IDM0Ni40TDU0LjUgMzQ4TDUyIDM1MC41TDUwLjYgMzUyTDQ4IDM1NC41TDQ2LjMgMzU2TDQ0IDM1OEw0MS41IDM2MEw0MCAzNjEuMkwzNiAzNjMuOUwzNS45IDM2NEwzMiAzNjYuNUwyOS4yIDM2OEwyOCAzNjguOEwyNCAzNzAuN0wyMC40IDM3MkwyMCAzNzIuMkwxNiAzNzMuNUwxMiAzNzQuMkw4IDM3NC4zTDQgMzczLjNMMS44IDM3MkwwIDM3MU03ODIuMyAzNDBMNzg0IDMzOS41TDc4OCAzMzlMNzkyIDMzOS4yTDc5NC4xIDM0MEw3OTYgMzQxLjJMNzk4LjMgMzQ0TDc5OS42IDM0OEw3OTkuNyAzNTJMNzk5LjEgMzU2TDc5OC4xIDM2MEw3OTYuOSAzNjRMNzk2IDM2Ni42TDc5NS41IDM2OEw3OTQuMSAzNzJMNzkyLjggMzc2TDc5MiAzNzguNUw3OTEuNSAzODBMNzkwLjMgMzg0TDc4OS4yIDM4OEw3ODggMzkyTDc4OCAzOTIuMkw3ODYuOCAzOTZMNzg1LjMgNDAwTDc4NCA0MDMuNEw3ODMuNyA0MDRMNzgxLjkgNDA4TDc4MCA0MTEuNUw3NzkuNyA0MTJMNzc3LjIgNDE2TDc3NiA0MTcuN0w3NzQuMyA0MjBMNzcyIDQyM0w3NzEuMSA0MjRMNzY4IDQyNy43TDc2Ny44IDQyOEw3NjQuMyA0MzJMNzY0IDQzMi4zTDc2MC42IDQzNkw3NjAgNDM2LjZMNzU2LjYgNDQwTDc1NiA0NDAuNkw3NTIuMiA0NDRMNzUyIDQ0NC4xTDc0OCA0NDdMNzQ2LjEgNDQ4TDc0NCA0NDguOUw3NDAgNDUwLjFMNzM2IDQ1MC42TDczMiA0NTAuM0w3MjggNDQ5LjNMNzI1IDQ0OEw3MjQgNDQ3LjRMNzIwIDQ0NEw3MjAgNDQ0TDcxNy44IDQ0MEw3MTcgNDM2TDcxNy4xIDQzMkw3MTcuNyA0MjhMNzE4LjYgNDI0TDcxOS42IDQyMEw3MjAgNDE4LjJMNzIwLjUgNDE2TDcyMS4zIDQxMkw3MjIuMSA0MDhMNzIyLjggNDA0TDcyMy42IDQwMEw3MjQgMzk4TDcyNC40IDM5Nkw3MjUuNCAzOTJMNzI2LjUgMzg4TDcyNy42IDM4NEw3MjggMzgyLjlMNzI5IDM4MEw3MzAuNiAzNzZMNzMyIDM3Mi44TDczMi40IDM3Mkw3MzQuNyAzNjhMNzM2IDM2Nkw3MzcuNiAzNjRMNzQwIDM2MS4zTDc0MS40IDM2MEw3NDQgMzU4TDc0NyAzNTZMNzQ4IDM1NS40TDc1MiAzNTMuM0w3NTQuNiAzNTJMNzU2IDM1MS4zTDc2MCAzNDkuNUw3NjMuMyAzNDhMNzY0IDM0Ny43TDc2OCAzNDUuOUw3NzIgMzQ0TDc3NiAzNDIuM0w3ODAgMzQwLjdMNzgyLjMgMzQwTTc3MiAzNDRMNzcyIDM0NE00MC4xIDQxMkw0NCA0MTEuOUw0Ni4yIDQxMkw0OCA0MTIuMUw1MiA0MTIuN0w1NiA0MTMuN0w2MCA0MTVMNjIuNiA0MTZMNjQgNDE2LjdMNjggNDE5TDY5LjYgNDIwTDcyIDQyMi4yTDc0LjEgNDI0TDc2IDQyNy4xTDc2LjYgNDI4TDc2LjggNDMyTDc2IDQzMy4xTDczLjMgNDM2TDcyIDQzNi42TDY4IDQzOC4yTDY0IDQzOS40TDYxLjkgNDQwTDYwIDQ0MC40TDU2IDQ0MS4xTDUyIDQ0MS44TDQ4IDQ0Mi4zTDQ0IDQ0Mi43TDQwIDQ0Mi44TDM2IDQ0Mi41TDMyIDQ0MS41TDI4LjkgNDQwTDI4IDQzOS40TDI0LjUgNDM2TDI0IDQzNS40TDIxLjcgNDMyTDIwIDQyOC45TDE5LjUgNDI4TDE3LjggNDI0TDE2LjggNDIwTDE4IDQxNkwyMCA0MTVMMjQgNDE0LjJMMjggNDEzLjZMMzIgNDEzTDM2IDQxMi40TDQwIDQxMkw0MC4xIDQxMk03OTUuMSA0NDBMNzk2IDQzOS44TDgwMCA0MzkuM0w4MDQgNDM5LjRMODA3LjMgNDQwTDgwOCA0NDAuMUw4MTIgNDQxLjZMODE2IDQ0My43TDgxNi40IDQ0NEw4MjAgNDQ3TDgyMSA0NDhMODI0IDQ1MS43TDgyNC4yIDQ1Mkw4MjYuNCA0NTZMODI4IDQ1OS42TDgyOC4yIDQ2MEw4MjkuNCA0NjRMODMwLjIgNDY4TDgzMC43IDQ3Mkw4MzAuNyA0NzZMODMwLjIgNDgwTDgyOC44IDQ4NEw4MjggNDg1LjNMODI1LjcgNDg4TDgyNCA0ODkuM0w4MjAgNDkxLjNMODE2LjggNDkyTDgxNiA0OTIuMUw4MTIgNDkyLjNMODA5LjIgNDkyTDgwOCA0OTEuOUw4MDQgNDkxLjFMODAwIDQ4OS45TDc5NiA0ODguNEw3OTUuMSA0ODhMNzkyIDQ4Ni41TDc4OCA0ODQuMUw3ODcuOCA0ODRMNzg0IDQ4MC45TDc4MyA0ODBMNzgwIDQ3Ni41TDc3OS42IDQ3Nkw3NzcuMiA0NzJMNzc2IDQ2OC45TDc3NS42IDQ2OEw3NzQuNyA0NjRMNzc0LjYgNDYwTDc3NS40IDQ1Nkw3NzYgNDU0LjVMNzc3LjIgNDUyTDc4MCA0NDguNEw3ODAuNCA0NDhMNzg0IDQ0NUw3ODUuNCA0NDRMNzg4IDQ0Mi41TDc5MiA0NDAuOUw3OTUuMSA0NDBNODcuMiA1NTZMODggNTU1LjJMOTAuNiA1NTJMOTIgNTUwLjRMOTMuOSA1NDhMOTYgNTQ1LjJMOTYuOSA1NDRMOTkuNyA1NDBMMTAwIDUzOS41TDEwMi4zIDUzNkwxMDQgNTMzLjNMMTA0LjggNTMyTDEwNy41IDUyOEwxMDggNTI3LjJMMTEwLjQgNTI0TDExMiA1MjIuMUwxMTQgNTIwTDExNiA1MTguMUwxMTguNiA1MTZMMTIwIDUxNC45TDEyNCA1MTIuNEwxMjQuNiA1MTJMMTI4IDUxMC4xTDEzMiA1MDhMMTMyIDUwOEwxMzYgNTA2TDE0MCA1MDQuMUwxNDAuMSA1MDRMMTQ0IDUwMi4xTDE0OCA1MDAuM0wxNDguNyA1MDBMMTUyIDQ5OC42TDE1NiA0OTdMMTU5LjIgNDk2TDE2MCA0OTUuN0wxNjQgNDk0LjhMMTY4IDQ5NC4zTDE3MiA0OTQuNEwxNzYgNDk1LjNMMTc3LjUgNDk2TDE4MCA0OTcuNUwxODIuNiA1MDBMMTg0IDUwMi4yTDE4NC45IDUwNEwxODYgNTA4TDE4Ni40IDUxMkwxODYuNCA1MTZMMTg2IDUyMEwxODUuNCA1MjRMMTg0LjcgNTI4TDE4NCA1MzEuMUwxODMuOCA1MzJMMTgyLjggNTM2TDE4MS43IDU0MEwxODAuNSA1NDRMMTgwIDU0NS40TDE3OS4xIDU0OEwxNzcuNCA1NTJMMTc2IDU1NC44TDE3NS4zIDU1NiIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjZmZmZmZmIiBzdHJva2Utd2lkdGg9IjEuMSIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIiBzdHJva2Utb3BhY2l0eT0iMSIvPjxwYXRoIGQ9Ik0wIDIxNy4yTDQgMjE2LjlMOCAyMTcuMkwxMiAyMThMMTYgMjE5LjRMMTcuNSAyMjBMMjAgMjIxLjFMMjQgMjIzLjNMMjUuMyAyMjRMMjggMjI1LjZMMzIgMjI4TDMyLjEgMjI4TDM2IDIzMC4yTDM5LjYgMjMyTDQwIDIzMi4yTDQ0IDIzMy45TDQ4IDIzNS4zTDUwLjQgMjM2TDUyIDIzNi41TDU2IDIzNy41TDYwIDIzOC4zTDY0IDIzOS4yTDY4IDI0MEw2OC4xIDI0MEw3MiAyNDAuOEw3NiAyNDEuNkw4MCAyNDIuNUw4NCAyNDMuNUw4NiAyNDRMODggMjQ0LjZMOTIgMjQ1LjdMOTYgMjQ3TDk4LjggMjQ4TDEwMCAyNDguNUwxMDQgMjUwLjNMMTA2LjkgMjUyTDEwOCAyNTIuOEwxMTEuMSAyNTZMMTEyIDI1Ny4xTDExMy43IDI2MEwxMTUuNCAyNjRMMTE2IDI2NS43TDExNi43IDI2OEwxMTcuNiAyNzJMMTE4LjMgMjc2TDExOC44IDI4MEwxMTkgMjg0TDExOC45IDI4OEwxMTguNCAyOTJMMTE3LjMgMjk2TDExNiAyOTkuMUwxMTUuNiAzMDBMMTEyLjYgMzA0TDExMiAzMDQuNkwxMDggMzA3LjZMMTA3LjMgMzA4TDEwNCAzMDkuNUwxMDAgMzEwLjlMOTYgMzExLjhMOTUuMiAzMTJMOTIgMzEyLjZMODggMzEzLjNMODQgMzEzLjlMODAgMzE0LjZMNzYgMzE1LjRMNzMuNiAzMTZMNzIgMzE2LjRMNjggMzE3LjhMNjQgMzE5LjZMNjMuNCAzMjBMNjAgMzIyLjJMNTcuNyAzMjRMNTYgMzI1LjVMNTMuNiAzMjhMNTIgMzI5LjhMNTAuMSAzMzJMNDggMzM0LjZMNDYuOSAzMzZMNDQgMzM5LjRMNDMuNCAzNDBMNDAgMzQzLjVMMzkuNCAzNDRMMzYgMzQ2LjlMMzQuMyAzNDhMMzIgMzQ5LjVMMjggMzUxLjRMMjYgMzUyTDI0IDM1Mi43TDIwIDM1My4zTDE2IDM1My40TDEyIDM1Mi43TDkuOSAzNTJMOCAzNTEuM0w0IDM0OC45TDIuOSAzNDhMMCAzNDUuNk0xODcuOCAyODRMMTg4IDI4My45TDE5MiAyODIuOEwxOTYgMjgyLjVMMjAwIDI4Mi45TDIwNCAyODMuOEwyMDQuNiAyODRMMjA4IDI4NS4zTDIxMiAyODcuMUwyMTMuOCAyODhMMjE2IDI4OS4yTDIyMCAyOTEuNkwyMjAuNyAyOTJMMjI0IDI5NC4yTDIyNi45IDI5NkwyMjggMjk2LjdMMjMyIDI5OS4zTDIzMy4yIDMwMEwyMzYgMzAxLjhMMjM5LjUgMzA0TDI0MCAzMDQuM0wyNDQgMzA3TDI0NS4zIDMwOEwyNDggMzEwLjJMMjUwIDMxMkwyNTIgMzEzLjlMMjUzLjggMzE2TDI1NiAzMTguNkwyNTcgMzIwTDI1OS44IDMyNEwyNjAgMzI0LjNMMjYyIDMyOEwyNjQgMzMxLjdMMjY0LjEgMzMyTDI2NS43IDMzNkwyNjcgMzQwTDI2OCAzNDMuNkwyNjguMSAzNDRMMjY4LjcgMzQ4TDI2OS4xIDM1MkwyNjkuMSAzNTZMMjY4LjggMzYwTDI2OC4zIDM2NEwyNjggMzY1LjJMMjY3LjMgMzY4TDI2NiAzNzJMMjY0LjYgMzc2TDI2NCAzNzcuNUwyNjIuOSAzODBMMjYxLjEgMzg0TDI2MCAzODYuN0wyNTkuNCAzODhMMjU3LjYgMzkyTDI1NiAzOTUuOEwyNTUuOSAzOTZMMjU0LjEgNDAwTDI1Mi40IDQwNEwyNTIgNDA0LjhMMjUwLjMgNDA4TDI0OCA0MTEuNkwyNDcuNyA0MTJMMjQ0IDQxNS45TDI0My45IDQxNkwyNDAgNDE4LjVMMjM2LjYgNDIwTDIzNiA0MjAuMkwyMzIgNDIxLjNMMjI4IDQyMi4xTDIyNCA0MjIuOEwyMjAgNDIzLjNMMjE2IDQyMy41TDIxMiA0MjMuNEwyMDggNDIyLjhMMjA0IDQyMS4zTDIwMiA0MjBMMjAwIDQxOEwxOTguNyA0MTZMMTk3LjQgNDEyTDE5NyA0MDhMMTk3LjMgNDA0TDE5OC4xIDQwMEwxOTkuMyAzOTZMMjAwIDM5My43TDIwMC43IDM5MkwyMDIuMSAzODhMMjAzLjQgMzg0TDIwNCAzODAuOUwyMDQuMiAzODBMMjA0LjUgMzc2TDIwNC4xIDM3MkwyMDQgMzcxLjdMMjAzIDM2OEwyMDEuMiAzNjRMMjAwIDM2MkwxOTguOSAzNjBMMTk2LjEgMzU2TDE5NiAzNTUuOUwxOTIuOSAzNTJMMTkyIDM1MUwxODkuNCAzNDhMMTg4IDM0Ni41TDE4NS45IDM0NEwxODQgMzQxLjhMMTgyLjYgMzQwTDE4MCAzMzYuNEwxNzkuOCAzMzZMMTc3LjUgMzMyTDE3NiAzMjguNUwxNzUuOCAzMjhMMTc0LjYgMzI0TDE3My45IDMyMEwxNzMuNSAzMTZMMTczLjUgMzEyTDE3My45IDMwOEwxNzQuNiAzMDRMMTc1LjYgMzAwTDE3NiAyOTguOUwxNzcuMSAyOTZMMTc5LjEgMjkyTDE4MCAyOTAuN0wxODIuMiAyODhMMTg0IDI4Ni40TDE4Ny44IDI4NE03NTUuOSAzODBMNzU2IDM3OS45TDc2MCAzNzkuOEw3NjAuNCAzODBMNzYzIDM4NEw3NjMuMSAzODhMNzYxLjkgMzkyTDc2MCAzOTUuOUw3NTkuOSAzOTZMNzU2LjIgNDAwTDc1NiA0MDAuMkw3NTIgNDAyLjFMNzQ4IDQwMS4yTDc0Ny4yIDQwMEw3NDYuMyAzOTZMNzQ2LjggMzkyTDc0Ny45IDM4OEw3NDggMzg3LjlMNzUwLjggMzg0TDc1MiAzODIuNkw3NTUuOSAzODBNMTEwIDU1NkwxMTIgNTUyLjRMMTEyLjIgNTUyTDExNSA1NDhMMTE2IDU0Ni42TDExOC4xIDU0NEwxMjAgNTQxLjdMMTIxLjYgNTQwTDEyNCA1MzcuNUwxMjUuNiA1MzZMMTI4IDUzMy44TDEzMC4zIDUzMkwxMzIgNTMwLjdMMTM1LjkgNTI4TDEzNiA1MjcuOUwxNDAgNTI1LjZMMTQzLjEgNTI0TDE0NCA1MjMuNUwxNDggNTIyTDE1MiA1MjAuOEwxNTYgNTIwLjRMMTYwIDUyMS40TDE2Mi43IDUyNEwxNjQgNTI3LjZMMTY0LjEgNTI4TDE2NC4xIDUzMkwxNjQgNTMzTDE2My41IDUzNkwxNjIuNCA1NDBMMTYwLjkgNTQ0TDE2MCA1NDUuOEwxNTguOSA1NDhMMTU2LjIgNTUyTDE1NiA1NTIuM0wxNTIuNyA1NTYiIGZpbGw9Im5vbmUiIHN0cm9rZT0iI2ZmZmZmZiIgc3Ryb2tlLXdpZHRoPSIxLjEiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCIgc3Ryb2tlLW9wYWNpdHk9IjEiLz48cGF0aCBkPSJNMCAyNTkuNEw0IDI1Ni40TDUuMyAyNTZMOCAyNTUuMkwxMiAyNTUuMkwxNiAyNTUuOUwxNi40IDI1NkwyMCAyNTYuOEwyNCAyNTcuN0wyOCAyNTguNUwzMiAyNTguOUwzNiAyNTkuMUw0MCAyNTlMNDQgMjU4LjdMNDggMjU4LjNMNTIgMjU3LjhMNTYgMjU3LjRMNjAgMjU3LjJMNjQgMjU3LjNMNjggMjU3LjZMNzIgMjU4LjFMNzYgMjU5LjFMNzguOSAyNjBMODAgMjYwLjRMODQgMjYyLjNMODcgMjY0TDg4IDI2NC43TDkyIDI2Ny44TDkyLjIgMjY4TDk1LjcgMjcyTDk2IDI3Mi40TDk4IDI3Nkw5OS4zIDI4MEw5OS41IDI4NEw5OC40IDI4OEw5NiAyOTEuN0w5NS43IDI5Mkw5MiAyOTQuN0w4OS43IDI5Nkw4OCAyOTYuN0w4NCAyOTguMUw4MCAyOTkuMkw3Ni45IDMwMEw3NiAzMDAuMkw3MiAzMDEuMkw2OCAzMDIuM0w2NCAzMDMuNkw2Mi45IDMwNEw2MCAzMDUuMkw1NiAzMDcuMkw1NC44IDMwOEw1MiAzMDkuOUw0OS42IDMxMkw0OCAzMTMuNUw0NS42IDMxNkw0NCAzMTcuOUw0Mi4yIDMyMEw0MCAzMjIuOUwzOS4xIDMyNEwzNiAzMjcuN0wzNS43IDMyOEwzMiAzMzEuN0wzMS42IDMzMkwyOCAzMzQuNEwyNC4xIDMzNkwyNCAzMzZMMjAgMzM2LjVMMTYgMzM2TDE1LjkgMzM2TDEyIDMzNC40TDguMyAzMzJMOCAzMzEuN0w0LjIgMzI4TDQgMzI3LjhMMS4xIDMyNEwwIDMyMi4zIiBmaWxsPSJub25lIiBzdHJva2U9IiNmZmZmZmYiIHN0cm9rZS13aWR0aD0iMS4xIiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiIHN0cm9rZS1vcGFjaXR5PSIxIi8+PHBhdGggZD0iTTE2LjcgMjk2TDIwIDI5My42TDI0IDI5Mi43TDI4IDI5My43TDMwLjMgMjk2TDMwLjQgMzAwTDI4LjggMzA0TDI4IDMwNS4xTDI1LjEgMzA4TDI0IDMwOC44TDIwIDMwOS41TDE3LjMgMzA4TDE2IDMwNi42TDE0LjkgMzA0TDE0LjggMzAwTDE2IDI5N0wxNi43IDI5NiIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjZmZmZmZmIiBzdHJva2Utd2lkdGg9IjEuMSIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIiBzdHJva2Utb3BhY2l0eT0iMSIvPjwvc3ZnPg==";
		// \0guga-style
		const node = document.querySelector("style[data-dsh-guga]") ?? document.createElement("style");
		node.dataset.dshGuga = "";
		node.textContent = ".guga, .guga-model-menu[data-source=\"guga\"] {\n  --guga-bg: #f4f4f2;\n  --guga-panel: #fff;\n  --guga-elevated: #f4f4f2;\n  --guga-ink: #161616;\n  --guga-secondary: #555c5a;\n  --guga-muted: #78807e;\n  --guga-warning: #b3331d;\n  --guga-line: rgba(22,22,22,.14);\n  --guga-accent: #fffa00;\n  --guga-active: #00e593;\n  --guga-num: Bahnschrift, \"DIN Alternate\", \"JetBrains Mono\", Inter, sans-serif;\n  color-scheme: light;\n}\n.guga {\n  container-type: inline-size;\n  color: var(--guga-ink);\n  background: var(--guga-bg);\n  font: 14px/1.5 Inter, \"Microsoft YaHei UI\", \"PingFang SC\", system-ui, sans-serif;\n}\n:is(.guga, .guga-model-menu[data-source=\"guga\"])[data-guga-theme=\"dark\"] {\n  --guga-bg: #151717;\n  --guga-panel: #191919;\n  --guga-elevated: #202323;\n  --guga-ink: #f2f4f3;\n  --guga-secondary: #b8bfbc;\n  --guga-muted: #919996;\n  --guga-warning: #ff9680;\n  --guga-line: rgba(242,244,243,.12);\n  --guga-accent: #00ffa2;\n  --guga-active: #00ffa2;\n  color-scheme: dark;\n}\n.guga *, .guga *::before, .guga *::after { box-sizing: border-box; border-radius: 0; }\n.guga h1, .guga h2, .guga h3, .guga p, .guga dl, .guga dd { margin: 0; }\n.guga h1, .guga h2, .guga h3 { font-weight: 800; line-height: 1.2; }\n.guga h1 { font-size: clamp(1.7rem, 5cqw, 2.6rem); letter-spacing: -.04em; }\n.guga h2 { font-size: 1.35rem; }\n.guga h3 { font-size: 1rem; }\n.guga small { font-size: 12px; line-height: 1.55; color: var(--guga-secondary); }\n.guga button {\n  display: inline-flex;\n  justify-content: center;\n  align-items: center;\n  gap: 6px;\n  font: inherit;\n  font-size: 13px;\n  font-weight: 500;\n  color: inherit;\n  min-height: 34px;\n  margin: 0;\n  border: 1px solid var(--guga-line);\n  background: var(--guga-panel);\n  border-radius: 5px;\n  padding: 6px 12px;\n  white-space: nowrap;\n  cursor: pointer;\n  transition: background-color 120ms, border-color 120ms;\n}\n.guga button:not(:disabled):hover { background: var(--guga-elevated); border-color: var(--guga-muted); }\n.guga :is(button, input, summary, a):focus-visible { outline: 2px solid var(--guga-ink); outline-offset: 2px; }\n.guga :is(button, input):disabled { opacity: .55; cursor: default; }\n.guga button:is([aria-pressed=\"true\"], .guga-primary):not(:disabled) { background: var(--guga-accent); color: #070808; }\n.guga-num { font-family: var(--guga-num); font-variant-numeric: tabular-nums; }\n.guga-console { max-width: 830px; margin: auto; padding: clamp(12px, 4cqw, 28px); }\n.guga-docline, .guga-heading, .guga-pass, .guga-update-result, .guga-update-actions {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  flex-wrap: wrap;\n  gap: 10px;\n}\n.guga-docline { padding: 2px 0; }\n.guga-docline small { overflow-wrap: anywhere; }\n.guga-brand { display: flex; max-width: 100%; }\n.guga-identity { display: inline-flex; align-items: center; min-width: 0; gap: 7px; overflow-wrap: anywhere; }\n.guga-eyebrow {\n  color: var(--guga-secondary);\n  font: 650 .69rem/1.25 var(--guga-num);\n  letter-spacing: .16em;\n  text-transform: uppercase;\n  margin-bottom: 5px;\n}\n.guga-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }\n.guga-panel { background: var(--guga-panel); border: 1px solid var(--guga-line); min-width: 0; }\n.guga-account { position: relative; margin-top: 16px; padding: clamp(14px, 4cqw, 24px); overflow-wrap: anywhere; }\n.guga-account::before, .guga-account::after { position: absolute; content: \"\"; width: 13px; height: 13px; pointer-events: none; }\n.guga-account::before { top: 3px; left: 3px; border-top: 1px solid; border-left: 1px solid; }\n.guga-account::after { bottom: 3px; right: 3px; border-bottom: 1px solid; border-right: 1px solid; }\n.guga-dot { flex: none; width: 7px; height: 7px; background: var(--guga-muted); }\n.guga-dot[data-active=\"true\"] { background: var(--guga-active); border: 1px solid rgba(22,22,22,.4); }\n.guga dl.guga-metrics { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); border-top: 1px solid var(--guga-line); margin-top: 16px; padding: 14px 0; }\n.guga dl.guga-metrics-large { grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); padding-bottom: 4px; }\n.guga dl.guga-metrics-large:has(> :nth-child(3)) { grid-template-columns: 1.05fr 1.05fr .9fr; }\n.guga-metrics > div { min-width: 0; padding: 10px 13px; border-inline-end: 1px solid var(--guga-line); }\n.guga-metrics > div:first-child { padding-inline-start: 0; }\n.guga-metrics > div:last-child { padding-inline-end: 0; border-inline-end: 0; }\n.guga-metrics dt { font-size: .8rem; color: var(--guga-secondary); }\n.guga-metrics dd { font-size: clamp(1.05rem, 3cqw, 1.6rem); font-weight: 700; overflow-wrap: anywhere; }\n.guga-metrics-large dd { font-size: clamp(17px, 4.7cqw, 30px); line-height: 1.2; margin-top: 3px; }\n.guga-wallet-status { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 10px; padding-bottom: 8px; }\n.guga-heading + .guga-wallet-status { border-top: 1px solid var(--guga-line); margin-top: 16px; padding-block: 14px; }\n.guga button.guga-refresh-wallet { background: transparent; color: var(--guga-secondary); border-color: transparent; padding-inline: 6px; margin-right: -6px; }\n.guga button.guga-refresh-wallet:not(:disabled):hover { color: var(--guga-ink); background: var(--guga-elevated); border-color: transparent; }\n.guga-pass { border-top: 1px solid var(--guga-line); padding: 12px 0; gap: 6px 12px; }\n.guga-pass-info { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 10px; min-width: 0; }\n.guga-pass[data-inactive=\"true\"] { color: var(--guga-secondary); }\n.guga-pass-balance { font-size: 13px; text-align: end; }\n.guga-pass progress { display: block; width: 100%; min-width: 88px; height: 3px; margin-top: 5px; border: 0; appearance: none; background: var(--guga-line); }\n.guga-pass progress::-webkit-progress-bar { background: transparent; }\n.guga-pass progress::-webkit-progress-value { background: var(--guga-active); }\n.guga-pass progress::-moz-progress-bar { background: var(--guga-active); }\n.guga-notice { margin-top: 10px; border: 1px solid var(--guga-line); border-left-color: var(--guga-ink); padding: 6px 10px; overflow-wrap: anywhere; }\n.guga-notice::before { content: \"\"; display: inline-block; width: 8px; height: 8px; margin-right: 8px; background: var(--guga-accent); border: 1px solid var(--guga-ink); }\n.guga-notice summary { display: inline; cursor: pointer; }\n.guga-notice:not([open]) summary { display: inline-block; max-width: calc(100% - 24px); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; vertical-align: bottom; }\n@container (max-width: 520px) {\n  .guga-metrics > div { padding: 4px 6px; }\n  .guga-docline { gap: 6px; }\n  .guga-pass-info { flex-direction: column; }\n}\n@media (prefers-reduced-motion: reduce) { .guga * { transition: none !important; animation: none !important; } }\n.guga { position: relative; isolation: isolate; border-top: 3px solid transparent; border-image: linear-gradient(90deg,#ff00f0 16%,#fffa00 16% 64%,#00ffa2 64%) 1; }\n.guga::before { position: absolute; inset: 0; z-index: -1; pointer-events: none; content: \"\"; background: currentColor; opacity: .075; mask: var(--guga-terrain) center / cover no-repeat; }\n.guga-brand img { display: block; width: clamp(108px, 27cqw, 146px); max-width: 100%; height: auto; }\n.guga-connection { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding-top: 16px; border-top: 1px solid var(--guga-line); }\n.guga-heading + .guga-connection { margin-top: 16px; }\n.guga-account-actions { justify-content: space-between; }\n.guga button.guga-disconnect { color: var(--guga-secondary); border-color: transparent; }\n.guga button.guga-disconnect:not(:disabled):hover { color: var(--guga-warning); border-color: transparent; }\n.guga [role=\"alert\"] { color: var(--guga-warning); font-size: 13px; }\n.guga-updates { border-top: 1px solid var(--guga-line); padding-top: 14px; margin-top: 8px; }\n.guga-updates > small { display: block; margin-top: 6px; }\n.guga-update-row { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 6px 12px; }\n.guga-update-row > small { grid-column: 1 / -1; }\n.guga-update-actions { grid-column: 2; grid-row: 1; }\n.guga-update-actions button { min-width: 80px; }\n.guga-switch { display: inline-flex; justify-self: start; align-items: center; gap: 10px; min-height: 34px; font-weight: 600; cursor: pointer; }\n.guga .guga-switch input[type=\"checkbox\"] {\n  appearance: none;\n  flex: none;\n  display: flex;\n  align-items: center;\n  width: 34px;\n  height: 20px;\n  min-height: 0;\n  padding: 3px;\n  margin: 0;\n  border: 0;\n  border-radius: 10px;\n  background: var(--guga-muted);\n  cursor: pointer;\n  transition: background-color 140ms;\n}\n.guga .guga-switch input::before {\n  content: \"\";\n  width: 14px;\n  height: 14px;\n  border-radius: 50%;\n  background: var(--guga-panel);\n  transition: transform 140ms;\n}\n.guga .guga-switch input[type=\"checkbox\"]:checked { background: var(--guga-active); }\n.guga .guga-switch input:checked::before { transform: translateX(14px); background: #111; }\n.guga-version { font-size: 12px; color: var(--guga-secondary); }\n.guga-version .guga-num { font-size: 14px; color: var(--guga-ink); }\n.guga-update-result:not(:empty) { font-size: 13px; margin-top: 10px; }\n@container (max-width: 420px) {\n  .guga-update-row { grid-template-columns: minmax(0, 1fr); gap: 4px; }\n  .guga-update-actions { grid-area: auto; margin-top: 8px; }\n  .guga-pass-balance { text-align: start; }\n}\n@media (forced-colors: active) {\n  .guga .guga-switch input[type=\"checkbox\"] { appearance: auto; width: 20px; }\n  .guga .guga-switch input::before { display: none; }\n}\n.guga-user-code { font-size: 1.5rem; width: fit-content; padding: 4px 10px; background: var(--guga-elevated); letter-spacing: .08em; }\n.guga-connection a { width: fit-content; color: inherit; overflow-wrap: anywhere; }\n.guga-model-trigger, .guga-model-menu {\n  font: 400 14px/1.45 system-ui, \"Microsoft YaHei UI\", sans-serif;\n}\n.guga-model-trigger {\n  display: inline-flex;\n  align-items: center;\n  gap: 7px;\n  min-width: 0;\n  max-width: min(270px, 49vw);\n  padding: 5px 8px;\n  color: inherit;\n  border: 0;\n  border-radius: 8px;\n  background: transparent;\n  cursor: pointer;\n}\n.guga-model-trigger > span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.guga-model-trigger small { opacity: .65; white-space: nowrap; }\n.guga-model-trigger svg { flex: none; width: 14px; height: 14px; opacity: .65; }\n.guga-model-trigger:hover { background: color-mix(in srgb, currentColor 8%, transparent); }\n.guga-model-menu svg { flex: none; display: block; }\n.guga-model-menu[data-source=\"native\"] {\n  --guga-bg: var(--dsw-alias-bg-layer-1, Canvas);\n  --guga-panel: var(--guga-bg);\n  --guga-ink: var(--dsw-alias-text-primary, CanvasText);\n  --guga-secondary: color-mix(in srgb, var(--guga-ink) 72%, transparent);\n  --guga-line: color-mix(in srgb, var(--guga-ink) 15%, transparent);\n  --guga-muted: color-mix(in srgb, var(--guga-ink) 40%, transparent);\n  --guga-num: system-ui, \"Microsoft YaHei UI\", sans-serif;\n  --guga-active: #3c79df;\n  --guga-warning: var(--guga-ink);\n  font-family: system-ui, \"Microsoft YaHei UI\", sans-serif;\n  border-radius: 12px;\n}\n.guga-model-menu[data-source=\"native\"] :is(.guga-model-search, button, select) { border-radius: 6px; }\n.guga-model-menu[data-source=\"native\"] .guga-model-columns [aria-pressed=\"true\"] {\n  background: color-mix(in srgb, var(--guga-active) 14%, transparent);\n  color: inherit;\n  box-shadow: none;\n}\n.guga-model-menu[data-source=\"native\"] button { font-weight: 400; font-size: 14px; }\n.guga-model-menu[data-source=\"native\"] .guga-model-heading strong { font-weight: 600; font-size: 14px; }\n.guga-model-status, .guga-model-status > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.guga-model-status > span + span::before { content: \" · \"; }\n.guga-model-menu {\n  --rail: 144px;\n  padding: 0;\n  position: fixed;\n  z-index: 1000;\n  box-sizing: border-box;\n  display: flex;\n  flex-direction: column;\n  overflow: hidden;\n  background: var(--guga-panel);\n  color: var(--guga-ink);\n  border: 1px solid var(--guga-line);\n  border-radius: 7px;\n  box-shadow: 0 10px 36px #0002, 0 2px 6px #0001;\n  outline: none;\n  container-type: inline-size;\n}\n.guga-model-menu[data-source=\"guga\"] {\n  background: var(--guga-bg);\n  isolation: isolate;\n}\n.guga-model-menu[data-source=\"guga\"]::after {\n  position: absolute;\n  inset: 0;\n  z-index: -1;\n  pointer-events: none;\n  content: \"\";\n  background: currentColor;\n  opacity: .095;\n  mask: var(--guga-terrain) center / cover no-repeat;\n}\n.guga-model-menu[data-source=\"guga\"]::before {\n  content: \"\";\n  flex: none;\n  height: 3px;\n  background: linear-gradient(90deg, #ff00f0 16%, #fffa00 16% 64%, #00ffa2 64%);\n}\n.guga-model-menu *, .guga-model-menu *::before { box-sizing: border-box; }\n.guga-model-menu :is(button, input, select) {\n  color: inherit;\n  font: inherit;\n  margin: 0;\n  padding: 0;\n  border: 0;\n  border-radius: 0;\n  background: transparent;\n  min-width: 0;\n}\n.guga-model-menu :is(button, select) { cursor: pointer; }\n.guga-model-menu :is(button, select):disabled { cursor: default; opacity: .6; }\n.guga-model-menu :is(button, select):focus-visible { outline: 2px solid var(--guga-ink); outline-offset: -2px; }\n.guga-model-menu button:hover:not(:disabled, [aria-pressed=\"true\"]) { background: color-mix(in srgb, var(--guga-ink) 7%, transparent); }\n.guga-model-header {\n  display: grid;\n  grid-template-columns: minmax(0, 1fr) auto;\n  align-items: center;\n  padding: 6px 12px 10px;\n  gap: 6px;\n  border-bottom: 1px solid var(--guga-line);\n}\n.guga-model-header img { width: 85px; height: auto; }\n.guga-model-sources { display: flex; align-items: center; gap: 4px; }\n.guga-model-sources button { white-space: nowrap; }\n.guga-model-menu .guga-model-sources [aria-pressed=\"true\"] {\n  font-weight: 650;\n  background: color-mix(in srgb, var(--guga-active) 14%, transparent);\n}\n.guga-model-menu[data-source=\"guga\"] .guga-model-sources [aria-pressed=\"true\"] { background: transparent; }\n.guga-model-search, .guga-model-header button {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  min-height: 34px;\n  padding: 0 10px;\n  border-radius: 4px;\n  font-size: 13px;\n}\n.guga-model-search {\n  margin: 0;\n  grid-column: 1 / -1;\n  grid-row: 2;\n  border: 1px solid var(--guga-line);\n  color: var(--guga-secondary);\n  background: var(--guga-panel);\n  padding-right: 3px;\n}\n.guga-model-search:focus-within { border-color: var(--guga-muted); background: var(--guga-panel); }\n.guga-model-search input { flex: 1; width: 100%; height: 32px; outline: none; color: var(--guga-ink); }\n.guga-model-search input::-webkit-search-cancel-button { display: none; }\n.guga-model-search input::placeholder { color: var(--guga-secondary); }\n.guga-model-search button { padding: 6px; min-height: 28px; }\n.guga-model-header .guga-model-refresh { margin-left: 8px; white-space: nowrap; }\n.guga-model-columns {\n  display: grid;\n  grid-template-columns: var(--rail) minmax(0, 1fr);\n  flex: 1;\n  min-height: 0;\n}\n.guga-model-columns nav, .guga-model-list {\n  overflow: auto;\n  overscroll-behavior: contain;\n  scrollbar-width: thin;\n  scrollbar-color: var(--guga-muted) transparent;\n}\n.guga-model-columns nav {\n  padding: 8px 7px;\n  border-right: 1px solid var(--guga-line);\n}\n.guga-model-columns button {\n  display: flex;\n  width: 100%;\n  align-items: center;\n  gap: 8px;\n  min-height: 36px;\n  padding: 7px 10px;\n  text-align: start;\n  font-size: 13px;\n  border-radius: 3px;\n}\n.guga-model-columns button > span { flex: 1; min-width: 0; overflow-wrap: anywhere; }\n.guga-model-columns nav button:first-child { font-weight: 600; }\n.guga-model-columns small {\n  color: var(--guga-secondary);\n  font: 500 12px/1.4 var(--guga-num);\n  font-variant-numeric: tabular-nums;\n}\n.guga-model-columns nav [aria-pressed=\"true\"] {\n  background: var(--guga-ink);\n  color: var(--guga-panel);\n  box-shadow: inset 3px 0 var(--guga-active);\n}\n.guga-model-columns nav [aria-pressed=\"true\"] small { color: inherit; }\n.guga-model-list { padding: 0 12px 8px; background: color-mix(in srgb, var(--guga-panel) 52%, transparent); }\n.guga-model-list section { margin: 0; padding: 6px 0 9px; }\n.guga-model-list section + section { border-top: 1px solid var(--guga-line); }\n.guga-model-heading {\n  display: flex;\n  align-items: baseline;\n  justify-content: space-between;\n  padding: 7px 9px;\n  gap: 8px;\n}\n.guga-model-heading strong { font-weight: 700; overflow-wrap: anywhere; font-size: 15px; }\n.guga-model-window {\n  display: inline-block;\n  margin-inline-start: 8px;\n  color: var(--guga-secondary);\n  font: 500 12px/1.4 var(--guga-num);\n  font-variant-numeric: tabular-nums;\n  white-space: nowrap;\n}\n.guga-model-heading small { white-space: nowrap; }\n.guga-model-menu .guga-model-row { padding-right: 33px; position: relative; min-height: 37px; }\n.guga-model-row small {\n  text-align: end;\n  font-size: 13px;\n  color: var(--guga-ink);\n  max-width: 40%;\n  overflow-wrap: anywhere;\n  white-space: normal;\n  opacity: 1;\n}\n.guga-model-row[aria-pressed=\"true\"] {\n  font-weight: 600;\n  background: color-mix(in srgb, var(--guga-active) 16%, var(--guga-panel));\n  box-shadow: inset 3px 0 var(--guga-active);\n}\n.guga-model-row svg { position: absolute; right: 9px; }\n.guga-model-note {\n  margin: 0;\n  padding: 8px 14px;\n  color: var(--guga-secondary);\n  font-size: 13px;\n  overflow-wrap: anywhere;\n}\n.guga-model-note[role=\"alert\"] { overflow: auto; max-height: 22%; border-bottom: 1px solid var(--guga-line); color: var(--guga-warning); }\n.guga-model-empty { text-align: center; padding-block: 28px; }\n.guga-model-footer {\n  border-top: 1px solid var(--guga-line);\n  color: var(--guga-secondary);\n  display: flex;\n  justify-content: space-between;\n  align-items: center;\n  gap: 12px;\n  padding: 6px 14px;\n  min-height: 42px;\n  font-size: 12px;\n}\n.guga-model-status i { display: inline-block; width: 7px; height: 7px; margin-right: 7px; background: var(--guga-active); }\n.guga-model-effort { flex: none; display: flex; align-items: center; gap: 7px; }\n.guga-model-effort select {\n  max-width: 114px;\n  font-size: 13px;\n  font-weight: 550;\n  color: var(--guga-ink);\n  background: var(--guga-panel);\n  border: 1px solid var(--guga-line);\n  border-radius: 4px;\n  min-height: 30px;\n  padding-inline: 7px;\n}\n@container (max-width: 470px) {\n  .guga-model-columns { --rail: 103px; }\n  .guga-model-header { padding: 5px 8px 8px; gap: 5px; }\n  .guga-model-sources { gap: 1px; }\n  .guga-model-header .guga-model-sources button { padding-inline: 8px; font-size: 13px; }\n  .guga-model-header img { width: 79px; }\n  .guga-model-header .guga-model-refresh { margin-left: 2px; }\n  .guga-model-refresh span, .guga-model-columns nav small, .guga-model-heading small { display: none; }\n  .guga-model-columns nav { padding-inline: 4px; }\n  .guga-model-columns nav button { padding-inline: 7px; }\n  .guga-model-list { padding-inline: 6px; }\n  .guga-model-heading { padding: 7px 6px; }\n  .guga-model-heading strong { font-size: 14px; }\n  .guga-model-menu .guga-model-row { padding-inline: 7px 6px; flex-wrap: wrap; gap: 2px 5px; }\n  .guga-model-columns .guga-model-row > span { flex: 1 1 109px; }\n  .guga-model-row small { margin-inline-start: auto; max-width: none; }\n  .guga-model-row svg { position: static; }\n  .guga-model-footer { padding-inline: 9px; gap: 6px; }\n  .guga-model-status > span { display: block; }\n  .guga-model-status > span + span { padding-left: 14px; }\n  .guga-model-status > span + span::before { content: none; }\n  .guga-model-effort { gap: 4px; }\n  .guga-model-effort select { max-width: 85px; }\n}\n@container (max-width: 330px) {\n  .guga-model-columns { --rail: 92px; }\n  .guga-model-header .guga-model-sources button { padding-inline: 5px; }\n  .guga-model-header img { width: 69px; }\n  .guga-model-search { padding-left: 5px; }\n}\n@media (pointer: coarse) {\n  .guga-model-columns button, .guga-model-menu .guga-model-row { min-height: 44px; }\n  .guga-model-effort select, .guga-model-header .guga-model-refresh { min-height: 38px; }\n}\n\n/* Keep the host's exact text inset and font without editing the draft. */\n[data-composer-placeholder]:has(> .guga-prediction) { visibility: hidden; }\n.guga-prediction {\n  visibility: visible;\n  position: absolute;\n  inset-block-start: 0;\n  inset-inline-start: 0;\n  max-inline-size: 100%;\n  display: inline-flex;\n  gap: .65em;\n  align-items: center;\n  pointer-events: auto;\n  cursor: pointer;\n  user-select: none;\n  font: inherit;\n  color: inherit;\n}\n.guga-prediction > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.guga-prediction kbd {\n  flex: none; display: inline-flex; align-items: center; border-radius: 5px;\n  border: 1px solid color-mix(in srgb, currentColor 32%, transparent);\n  font: inherit; font-size: .82em; font-weight: 500; line-height: 1.5;\n  padding-inline: .48em;\n}\n.guga-prediction-announcement {\n  position: absolute; inline-size: 1px; block-size: 1px; clip-path: inset(50%); overflow: hidden;\n}\n.guga-prediction .guga-tap { display: none; }\n@media (pointer: coarse) {\n  .guga-prediction .guga-tab { display: none; }\n  .guga-prediction .guga-tap { display: inline; }\n  .guga-prediction { padding-block-end: .5em; }\n}\n";
		if (!node.isConnected) document.head.appendChild(node);
		// src/client/GugaSection.tsx
		function walletTime(timestamp) {
			const time = new Date(timestamp);
			return time.toLocaleString("zh-CN", {
				...time.toDateString() !== (/* @__PURE__ */ new Date()).toDateString() && {
					month: "numeric",
					day: "numeric"
				},
				hour: "2-digit",
				minute: "2-digit",
				second: "2-digit",
				hour12: false
			});
		}
		function AccountPanel({ status, controls, refreshWallet }) {
			const wallet = status.wallet;
			const metrics = [];
			if (wallet?.balance !== void 0) metrics.push(["可用余额", valueMoney(wallet.balance)]);
			if (wallet?.used !== void 0) metrics.push(["累计消耗", valueMoney(wallet.used)]);
			if (wallet?.requests !== void 0) metrics.push(["请求数", valueNumber(wallet.requests)]);
			const stamp = wallet?.updatedAt && walletTime(wallet.updatedAt);
			const source = wallet?.source === "authorization" ? "授权时的数据" : wallet?.source === "usage" ? "账户摘要" : "上次更新";
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
				className: "guga-panel guga-account",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Heading, {
						english: "ACCOUNT & WALLET",
						title: "账户与余额",
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
							className: "guga-identity",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("i", {
								className: "guga-dot",
								"data-active": status.connected && !status.accountError
							}), wallet?.username ?? (!status.connected ? "未连接" : status.accountError ? "未同步" : "已连接")]
						})
					}),
					status.connected && metrics.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Metrics, {
						large: true,
						items: metrics
					}),
					status.connected && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "guga-wallet-status",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [status.accountError && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							role: "alert",
							children: status.accountError
						}), stamp && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("small", {
							role: "status",
							children: [
								source,
								" · ",
								stamp
							]
						})] }), refreshWallet]
					}),
					wallet?.packages?.map((pass) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PassStrip, { pass }, pass.id)),
					wallet?.subscriptions?.map((pass) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PassStrip, { pass }, "subscription-" + pass.id)),
					controls
				]
			});
		}
		function GugaSection({ status, controls, refreshWallet }) {
			const theme = useTheme();
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("main", {
				className: "guga",
				"data-guga-theme": theme,
				style: { "--guga-terrain": `url("${terrain_full_default}")` },
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "guga-console",
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("header", {
							className: "guga-docline",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "guga-brand",
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("img", {
									src: theme === "dark" ? guga_logo_h_green_dark_default : guga_logo_h_green_default,
									alt: "咕嘎中转站"
								})
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("small", { children: new URL(status.baseURL).host })]
						}),
						status.announcement && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("details", {
							className: "guga-notice",
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("summary", { children: status.announcement })
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)(AccountPanel, {
							status,
							controls,
							refreshWallet
						})
					]
				})
			});
		}
		// src/client/connection.tsx
		function validEndpoint(value) {
			if (typeof value !== "string") return false;
			try {
				return ["https:", "http:"].includes(new URL(value).protocol);
			} catch {
				return false;
			}
		}
		async function request(action) {
			const response = await fetch("/guga/" + (action ?? "status"), {
				method: action ? "POST" : "GET",
				credentials: "same-origin",
				redirect: "error",
				headers: {
					"x-dsh-guga": "1",
					accept: "application/json"
				}
			});
			const body = await response.json().catch(() => null);
			if (!response.ok) throw new Error(body?.message || "无法读取咕嘎连接状态。");
			if (typeof body?.connected !== "boolean" || !validEndpoint(body.baseURL)) throw new Error("未收到咕嘎插件的连接状态。请确认插件已启用并重启 DSH。");
			if (typeof body.prediction === "boolean") publishPrediction(body.prediction);
			return body;
		}
		function UpdateControls({ update, busy, act }) {
			const hint = (0, react.useId)();
			const needsRestart = update.installed && update.installed !== update.current;
			const version = /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
				className: "guga-version",
				children: [
					needsRestart ? "运行中版本" : "当前版本",
					" ",
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
						className: "guga-num",
						children: ["v", update.current]
					})
				]
			});
			if (update.supported === false) return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "guga-updates",
				children: [version, /* @__PURE__ */ (0, react_jsx_runtime.jsx)("small", { children: "此版本的 DSH 不支持插件内更新，请手动安装新版插件。" })]
			});
			const checking = busy === "checkUpdate";
			const installing = busy === "installUpdate";
			const enabled = busy === "enableUpdates" || busy !== "disableUpdates" && update.enabled;
			const message = busy === "enableUpdates" ? "正在开启自动更新并检查正式版…" : busy === "disableUpdates" ? "正在关闭自动更新…" : checking ? "正在检查 GitHub 正式版…" : installing ? "正在安装 v" + update.available + "…" : update.message;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
				className: "guga-updates",
				"aria-label": "插件更新",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "guga-update-row",
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
							className: "guga-switch",
							children: ["自动更新", /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
								type: "checkbox",
								role: "switch",
								checked: enabled,
								disabled: !!busy,
								"aria-describedby": hint,
								onChange: (e) => void act(e.target.checked ? "enableUpdates" : "disableUpdates")
							})]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("small", {
							id: hint,
							children: "自动安装 GitHub 正式版，不会重启 DSH。"
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "guga-update-actions",
							children: [version, !update.installed && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								disabled: !!busy,
								onClick: () => void act("checkUpdate"),
								children: checking ? "检查中…" : "检查更新"
							})]
						})
					]
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "guga-update-result",
					role: "status",
					children: [message && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: message }), update.available && !update.installed && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						className: "guga-primary",
						disabled: !!busy,
						onClick: () => void act("installUpdate"),
						children: installing ? "安装中…" : "安装 v" + update.available
					})]
				})]
			});
		}
		function GugaConnection() {
			const [status, setStatus] = (0, react.useState)();
			const [error, setError] = (0, react.useState)("");
			const [action, setAction] = (0, react.useState)();
			const busy = !!action;
			const predictionHint = (0, react.useId)();
			const [copied, setCopied] = (0, react.useState)(false);
			const [reload, setReload] = (0, react.useState)(0);
			const [notice, setNotice] = (0, react.useState)("");
			async function refresh() {
				setAction("refresh");
				setError("");
				setNotice("");
				try {
					await refreshModels();
					setNotice("模型目录已刷新。");
				} catch (error) {
					setError(error instanceof Error ? error.message : "刷新失败，请稍后重试。");
				} finally {
					setAction(void 0);
				}
			}
			const pending = status?.device;
			(0, react.useEffect)(() => {
				if (busy || status && !pending) return;
				let live = true;
				let timer;
				async function read() {
					try {
						const result = await request();
						if (live) {
							setStatus(result);
							setError("");
						}
					} catch (cause) {
						if (live) setError(cause instanceof Error ? cause.message : "连接状态读取失败。");
					} finally {
						if (live && pending) timer = setTimeout(read, 1200);
					}
				}
				read();
				return () => {
					live = false;
					clearTimeout(timer);
				};
			}, [
				status?.connected,
				pending?.userCode,
				busy,
				reload
			]);
			async function act(action) {
				setAction(action);
				setError("");
				setCopied(false);
				try {
					setNotice("");
					setStatus(await request(action === "wallet" ? void 0 : action));
				} catch (cause) {
					setError(cause instanceof Error ? cause.message : "操作失败，请重试。");
				} finally {
					setAction(void 0);
				}
			}
			async function copy(url) {
				try {
					await navigator.clipboard.writeText(url);
					setCopied(true);
				} catch {
					setError("无法自动复制，可右键复制下方链接。");
				}
			}
			if (!status) return error ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				role: "alert",
				children: [
					error,
					" ",
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						onClick: () => setReload(reload + 1),
						children: "重试"
					})
				]
			}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
				role: "status",
				children: "正在读取咕嘎连接状态…"
			});
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(GugaSection, {
				status,
				refreshWallet: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
					type: "button",
					className: "guga-refresh-wallet",
					disabled: busy,
					onClick: () => void act("wallet"),
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
						width: "14",
						height: "14",
						viewBox: "0 0 16 16",
						"aria-hidden": "true",
						fill: "none",
						stroke: "currentColor",
						strokeWidth: "1.5",
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M14 2v4h-4M2 14v-4h4M14 6A6.2 6.2 0 0 0 2 6M2 10a6.2 6.2 0 0 0 12 0" })
					}), action === "wallet" ? "刷新中…" : "刷新余额"]
				}),
				controls: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "guga-connection",
					children: [
						pending ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", { children: "在咕嘎网页登录并核对以下确认码。" }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("code", {
								className: "guga-user-code",
								children: pending.userCode
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "guga-actions",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: "guga-primary",
										disabled: busy,
										onClick: () => void act("open"),
										children: "打开系统浏览器"
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										onClick: () => void copy(pending.url),
										children: copied ? "已复制" : "复制链接"
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										disabled: busy,
										onClick: () => void act("cancel"),
										children: "取消"
									})
								]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("a", {
								href: pending.url,
								target: "_blank",
								rel: "noreferrer",
								children: "授权页链接"
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("small", {
								role: "status",
								children: "正在等待咕嘎站点确认…"
							})
						] }) : status.connected ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "guga-actions guga-account-actions",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								disabled: busy,
								onClick: () => void refresh(),
								children: action === "refresh" ? "刷新中…" : "刷新模型目录"
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: "guga-disconnect",
								disabled: busy,
								onClick: () => void act("logout"),
								children: action === "logout" ? "正在断开…" : "断开连接"
							})]
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("small", {
							role: "status",
							children: notice || "先刷新目录，再到「咕嘎 API」选择模型和分组。"
						})] }) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", { children: "使用咕嘎账号在站点网页完成设备授权。" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", { children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							className: "guga-primary",
							disabled: busy,
							onClick: () => void act("authorize"),
							children: "连接咕嘎账号"
						}) })] }),
						status.authError && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							role: "alert",
							children: status.authError
						}),
						!pending && typeof status.prediction === "boolean" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("section", {
							className: "guga-updates",
							"aria-label": "预测输入",
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "guga-update-row",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
									className: "guga-switch",
									children: ["AI 预测输入", /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
										type: "checkbox",
										role: "switch",
										checked: status.prediction,
										disabled: busy,
										"aria-describedby": predictionHint,
										onChange: (e) => void act(e.target.checked ? "enablePrediction" : "disablePrediction")
									})]
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("small", {
									id: predictionHint,
									children: "每轮回答后，使用当前对话模型额外请求一次，按模型计费。仅发送本轮问答的文字摘录。Tab 采用，Esc 忽略，不会自动发送。"
								})]
							})
						}),
						status.update && !pending && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(UpdateControls, {
							update: status.update,
							busy: action,
							act
						}),
						error && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							role: "alert",
							children: error
						})
					]
				})
			});
		}
		// src/client/model-compat.ts
		function mountModelOverride(slots, mount) {
			let unmount;
			function sync() {
				if (slots.entries("settings.section").some((entry) => entry.options.id === "subscription-hub") || slots.entries("conversation.input.right").some((entry) => entry.options.id === "codex-subscription-quota")) {
					unmount?.();
					unmount = void 0;
				} else unmount ??= mount();
			}
			sync();
			const stopSettings = slots.subscribe("settings.section", sync);
			const stopComposer = slots.subscribe("conversation.input.right", sync);
			return () => {
				stopSettings();
				stopComposer();
				unmount?.();
			};
		}
		// src/client/model-tree.ts
		const families = [
			[/^(?:gpt|chatgpt|codex|o[134])/, "GPT"],
			[/^(?:claude|anthropic)/, "Claude"],
			[/^(?:gemini|gemma)/, "Gemini"],
			[/^deepseek/, "DeepSeek"],
			[/^(?:qwen|qwq)/, "Qwen"],
			[/^glm/, "GLM"],
			[/^(?:kimi|moonshot)/, "Kimi"],
			[/^grok/, "Grok"],
			[/^minimax/, "MiniMax"],
			[/^doubao/, "Doubao"]
		];
		function seriesFor(name) {
			const family = modelFamily(name);
			return families.find(([pattern]) => pattern.test(family))?.[1] ?? "其他";
		}
		const sources = {
			guga: DISPLAY_NAME,
			official: "官方 API",
			custom: "自定义 API"
		};
		function sourceOf(id) {
			if (id === "guga") return "guga";
			return [
				"deepseek",
				"deepseek-account",
				"deepseek-official",
				"deepseek-api-key",
				"deepseek-api"
			].includes(id) ? "official" : "custom";
		}
		function normalize(value) {
			return value.normalize("NFKC").toLowerCase().replaceAll("×", "x");
		}
		function groupKey(provider, model) {
			return provider === "guga" ? "guga:" + splitRoute(model).group : "provider:" + provider;
		}
		function indexRoutes(groups, resolveText) {
			return groups.flatMap((provider) => {
				const source = sourceOf(provider.id);
				return provider.models.map((model) => {
					const text = model.badge?.text ?? (source === "guga" && model.description?.startsWith("咕嘎 API · ") ? model.description.slice(9).split("\n", 1)[0] : void 0);
					const badge = typeof text === "string" ? text : text && resolveText ? resolveText(text) : "";
					const capacity = source === "guga" ? /(?:^| · )(≈?\d+(?:\.\d+)?[kmbt]?)$/.exec(badge)?.[1] : void 0;
					const rate = capacity ? badge.slice(0, -capacity.length).replace(/ · $/, "") : badge;
					const parts = source === "guga" ? splitRoute(model.id) : void 0;
					const name = parts?.model ?? (model.name || model.id);
					const group = parts?.group ?? provider.name;
					const series = seriesFor(parts?.model ?? model.id);
					const label = group || "默认分组";
					const title = name + " · " + label;
					const search = normalize([
						sources[source],
						provider.name,
						model.id,
						title,
						series,
						badge
					].join(" "));
					return {
						id: JSON.stringify([provider.id, model.id]),
						section: JSON.stringify([source, parts?.model ?? model.id]),
						group: groupKey(provider.id, model.id),
						provider,
						model,
						badge,
						capacity,
						rate,
						name,
						label,
						series,
						source,
						search,
						title
					};
				});
			});
		}
		function routeTitle(row) {
			return row.source === "guga" ? row.title : row.name;
		}
		function add(map, id, count) {
			map.set(id, (map.get(id) ?? 0) + count);
		}
		function matchingModels(routes, query, usage = []) {
			const words = normalize(query).split(/\s+/).filter(Boolean);
			const byRoute = /* @__PURE__ */ new Map();
			const byGroup = /* @__PURE__ */ new Map();
			for (const [provider, model, count] of usage) {
				byRoute.set(JSON.stringify([provider, model]), count);
				add(byGroup, groupKey(provider, model), count);
			}
			const sections = /* @__PURE__ */ new Map();
			const seen = /* @__PURE__ */ new Set();
			const counts = {
				guga: 0,
				official: 0,
				custom: 0
			};
			const routeUses = (row) => byRoute.get(row.id) ?? 0;
			const groupUses = (row) => byGroup.get(row.group) ?? 0;
			for (const row of routes) {
				const { id, section: key, name, series, source } = row;
				if (seen.has(id)) continue;
				seen.add(id);
				let section = sections.get(key);
				if (!section) {
					section = {
						key,
						source,
						series,
						name,
						rows: [],
						uses: 0
					};
					sections.set(key, section);
				}
				section.uses += routeUses(row);
				if (words.every((word) => row.search.includes(word))) section.rows.push(row);
			}
			const matches = [...sections.values()].filter((section) => section.rows.length);
			for (const section of matches) {
				counts[section.source]++;
				const capacity = section.rows[0].capacity;
				if (capacity && section.rows.every((row) => row.capacity === capacity)) section.capacity = capacity;
				section.rows.sort((a, b) => routeUses(b) - routeUses(a) || groupUses(b) - groupUses(a));
			}
			return {
				sections: matches.sort((a, b) => b.uses - a.uses),
				counts
			};
		}
		function categoriesFor(sections) {
			const categories = /* @__PURE__ */ new Map();
			for (const { series, uses } of sections) {
				const entry = categories.get(series) ?? {
					count: 0,
					uses: 0
				};
				entry.count++;
				entry.uses += uses;
				categories.set(series, entry);
			}
			return [...categories].sort(([, a], [, b]) => b.uses - a.uses);
		}
		// src/client/model-menu.tsx
		function LegacyPortal({ children }) {
			return (0, react_dom.createPortal)(children, document.body);
		}
		const paths = {
			search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6",
			refresh: "M20 11a8 8 0 0 0-14-4L4 10m0-6v6h6m-6 3a8 8 0 0 0 14 4l2-3m0 6v-6h-6",
			check: "m5 12 4 4L19 6",
			close: "m6 6 12 12M18 6 6 18",
			down: "m6 9 6 6 6-6"
		};
		function Icon({ name }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
				width: "16",
				height: "16",
				"aria-hidden": "true",
				viewBox: "0 0 24 24",
				fill: "none",
				stroke: "currentColor",
				strokeWidth: "2",
				strokeLinecap: "round",
				strokeLinejoin: "round",
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: paths[name] })
			});
		}
		function selected(row, selection) {
			return row.provider.id === selection?.provider && row.model.id === selection.model;
		}
		function ModelMenu(props) {
			return props.useSession ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SessionMenu, {
				...props,
				useSession: props.useSession
			}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Menu, { ...props });
		}
		function SessionMenu({ useSession, ...props }) {
			const running = useSession((s) => s.running);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Menu, {
				...props,
				running
			});
		}
		function Menu({ locked, available, directory, load, select, resolveText, useDocumentPortal = () => LegacyPortal, running = false }) {
			const state = (0, react.useSyncExternalStore)((fn) => directory.subscribe(fn), () => directory.getSnapshot());
			const [open, setOpen] = (0, react.useState)(false);
			const trigger = (0, react.useRef)(null);
			const Portal = useDocumentPortal();
			const id = (0, react.useId)();
			const [confirmed, setConfirmed] = (0, react.useState)();
			const selection = state.current ?? (confirmed?.directory === directory ? confirmed.selection : void 0);
			(0, react.useEffect)(() => {
				if (state.current || confirmed?.directory !== directory) setConfirmed(void 0);
			}, [
				directory,
				state.current,
				confirmed
			]);
			(0, react.useEffect)(() => {
				setOpen(false);
			}, [
				directory,
				locked,
				available
			]);
			const routes = (0, react.useMemo)(() => indexRoutes(state.groups, resolveText), [state.groups, resolveText]);
			const hasGuga = state.groups.some((group) => group.id === PROVIDER);
			const [usage, setUsage] = (0, react.useState)([]);
			(0, react.useEffect)(() => {
				if (!available || running) return;
				const controller = new AbortController();
				const { signal } = controller;
				fetch("/guga/modelUsage", {
					headers: {
						"x-dsh-guga": "1",
						accept: "application/json"
					},
					credentials: "same-origin",
					redirect: "error",
					cache: "no-store",
					signal
				}).then(async (response) => {
					const body = response.ok ? await response.json() : null;
					if (!signal.aborted) setUsage(Array.isArray(body?.usage) ? body.usage : []);
				}).catch(() => {
					if (!signal.aborted) setUsage([]);
				});
				return () => controller.abort();
			}, [
				directory,
				available,
				running,
				hasGuga
			]);
			const current = routes.find((row) => selected(row, selection));
			const name = current ? routeTitle(current) : selection?.provider === "guga" ? splitRoute(selection.model).model : selection?.model ?? "选择模型";
			const effort = selection?.reasoningEffort ?? current?.model.reasoning?.defaultEffort;
			const selectedLevel = current?.model.reasoning?.efforts.find((item) => item.id === effort);
			const caption = current?.provider.id === "guga" && effort && !selectedLevel ? "重选力度" : current?.model.reasoning ? selectedLevel?.name ?? effort ?? "默认" : current && state.retainedEffort;
			function close(restoreFocus = false) {
				setOpen(false);
				if (restoreFocus) trigger.current?.focus({ preventScroll: true });
			}
			if (!available) return null;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
				type: "button",
				className: "guga-model-trigger",
				ref: trigger,
				disabled: locked,
				"aria-haspopup": "dialog",
				"aria-controls": open ? id : void 0,
				"aria-expanded": open,
				title: current?.title ?? name,
				"aria-label": "模型：" + name + (caption ? " · " + caption : ""),
				onClick: () => setOpen(!open),
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: name }),
					caption && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("small", { children: caption }),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, { name: "down" })
				]
			}), open && !locked && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Portal, { children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Picker, {
				id,
				trigger,
				routes,
				usage,
				current,
				selection,
				effort,
				state,
				load,
				close,
				submit: async (next) => {
					const result = await select(next);
					if (!result?.ok) throw new Error(result?.error.message || "当前会话无法切换模型");
					if (!directory.getSnapshot().current) setConfirmed({
						directory,
						selection: next
					});
				}
			}) })] });
		}
		function Picker({ id, trigger, routes, current, selection, effort, state, usage, load, close, submit }) {
			const theme = useTheme();
			const menu = (0, react.useRef)(null);
			const list = (0, react.useRef)(null);
			const search = (0, react.useRef)(null);
			const [query, setQuery] = (0, react.useState)("");
			const [source, setSource] = (0, react.useState)(() => selection ? sourceOf(selection.provider) : routes.some((row) => row.source === "guga") ? "guga" : routes[0]?.source ?? "guga");
			const [series, setSeries] = (0, react.useState)();
			const [allSources, setAllSources] = (0, react.useState)(false);
			const [error, setError] = (0, react.useState)("");
			const [refreshing, setRefreshing] = (0, react.useState)(false);
			const [saving, setSaving] = (0, react.useState)(false);
			const [notice, setNotice] = (0, react.useState)("");
			const busy = saving || state.pending != null;
			const searching = !!query.trim();
			const [weights] = (0, react.useState)(usage);
			const { sections, counts } = (0, react.useMemo)(() => matchingModels(routes, query, weights), [
				routes,
				query,
				weights
			]);
			const scoped = sections.filter((section) => section.source === source);
			const categories = categoriesFor(scoped);
			const family = series && categories.some(([name]) => name === series) ? series : void 0;
			const visible = allSources ? sections : family ? scoped.filter((item) => item.series === family) : scoped;
			const branded = source === "guga" && !allSources;
			const levels = current?.model.reasoning;
			const staleEffort = current?.provider.id === "guga" && effort && !levels?.efforts.some((item) => item.id === effort);
			const hideOff = current?.provider.id === "deepseek-account" || current?.provider.id === "deepseek-official";
			(0, react.useLayoutEffect)(() => {
				const anchor = trigger.current;
				const panel = menu.current;
				const doc = anchor.ownerDocument;
				const win = doc.defaultView;
				const reposition = (event) => {
					if (event?.target instanceof Node && panel.contains(event.target)) return;
					const rect = anchor.getBoundingClientRect();
					const viewport = win.visualViewport;
					const left = viewport?.offsetLeft ?? 0;
					const top = viewport?.offsetTop ?? 0;
					const w = viewport?.width ?? win.innerWidth;
					const h = viewport?.height ?? win.innerHeight;
					const width = Math.min(580, w - 24);
					const start = rect.left > left + w / 2 ? rect.right - width : rect.left;
					const above = rect.top - top >= top + h - rect.bottom;
					const space = (above ? rect.top - top : top + h - rect.bottom) - 18;
					const height = Math.min(456, h - 24, Math.max(space, 304));
					const y = above ? rect.top - height - 6 : rect.bottom + 6;
					Object.assign(panel.style, {
						left: Math.max(left + 12, Math.min(start, left + w - width - 12)) + "px",
						top: Math.max(top + 12, Math.min(y, top + h - height - 12)) + "px",
						width: width + "px",
						height: height + "px"
					});
				};
				const outside = (event) => {
					const path = event.composedPath();
					if (!path.includes(panel) && !path.includes(anchor)) close();
				};
				reposition();
				if (win.matchMedia("(pointer: fine)").matches) search.current?.focus({ preventScroll: true });
				else panel.focus({ preventScroll: true });
				doc.addEventListener("pointerdown", outside, true);
				win.addEventListener("resize", reposition);
				win.addEventListener("scroll", reposition, true);
				win.visualViewport?.addEventListener("resize", reposition);
				win.visualViewport?.addEventListener("scroll", reposition);
				return () => {
					doc.removeEventListener("pointerdown", outside, true);
					win.removeEventListener("resize", reposition);
					win.removeEventListener("scroll", reposition, true);
					win.visualViewport?.removeEventListener("resize", reposition);
					win.visualViewport?.removeEventListener("scroll", reposition);
				};
			}, [trigger]);
			(0, react.useLayoutEffect)(() => {
				if (!list.current) return;
				list.current.scrollTop = 0;
				menu.current?.querySelector("nav [aria-pressed=\"true\"]")?.scrollIntoView({ block: "nearest" });
			}, [
				source,
				family,
				allSources,
				query
			]);
			(0, react.useEffect)(() => {
				if (!notice) return;
				const timer = window.setTimeout(() => setNotice(""), 2500);
				return () => window.clearTimeout(timer);
			}, [notice]);
			async function refresh() {
				if (refreshing || busy) return;
				setRefreshing(true);
				setError("");
				setNotice("");
				try {
					const relay = allSources ? routes.some((row) => row.source === "guga") : source === "guga";
					if (relay) await refreshModels();
					await load(allSources || !relay);
					setNotice("目录已刷新");
				} catch (cause) {
					setError(cause instanceof Error ? cause.message : "刷新失败，请稍后重试。");
				} finally {
					setRefreshing(false);
				}
			}
			async function choose(next) {
				if (busy) return;
				setError("");
				setSaving(true);
				try {
					await submit(next);
					if (menu.current) close(true);
				} catch (cause) {
					setError(cause instanceof Error ? cause.message : "模型切换失败，请重试");
					setSaving(false);
				}
			}
			function changeQuery(value) {
				setQuery(value);
				setSeries(void 0);
				if (!value.trim()) setAllSources(false);
				setNotice("");
			}
			function keyboard(event) {
				if (event.nativeEvent.isComposing) return;
				const target = event.target;
				if (event.key === "Escape") {
					event.preventDefault();
					event.stopPropagation();
					if (query) {
						changeQuery("");
						search.current?.focus();
					} else close(true);
					return;
				}
				if (target.tagName === "SELECT" || !event.key.startsWith("Arrow") && event.key !== "Enter") return;
				const nav = !!target.closest("nav");
				const buttons = (inNav) => Array.from(event.currentTarget.querySelectorAll(inNav ? "nav button" : ".guga-model-row:not(:disabled)"));
				const rows = buttons(nav);
				const index = rows.indexOf(target);
				if (target === search.current && event.key === "Enter" && searching && rows.length === 1) {
					event.preventDefault();
					rows[0].click();
					return;
				}
				if (event.key === "ArrowDown" || event.key === "ArrowUp") {
					event.preventDefault();
					const step = event.key === "ArrowDown" ? 1 : -1;
					rows[index < 0 ? step > 0 ? 0 : rows.length - 1 : (index + step + rows.length) % rows.length]?.focus();
				} else if (index >= 0 && event.key === (nav ? "ArrowRight" : "ArrowLeft")) {
					event.preventDefault();
					const other = buttons(!nav);
					(other.find((button) => button.getAttribute("aria-pressed") === "true") ?? other[0])?.focus();
				}
			}
			function category(label, count, next) {
				return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
					type: "button",
					"aria-pressed": !allSources && next === family,
					onClick: () => {
						setAllSources(false);
						setSeries(next);
					},
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: label }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("small", { children: count })]
				}, next ?? "all");
			}
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				ref: menu,
				className: "guga-model-menu",
				id,
				"data-guga-theme": theme,
				"data-source": branded ? "guga" : "native",
				style: branded ? { "--guga-terrain": `url("${terrain_full_default}")` } : void 0,
				role: "dialog",
				"aria-label": "选择模型",
				tabIndex: -1,
				onKeyDown: keyboard,
				"aria-busy": busy || refreshing,
				onBlur: (event) => {
					const next = event.relatedTarget;
					if (next && next !== trigger.current && !event.currentTarget.contains(next)) close();
				},
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "guga-model-header",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "guga-model-sources",
								role: "group",
								"aria-label": "模型来源",
								children: Object.keys(sources).map((key) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									"aria-label": sources[key],
									"aria-pressed": !allSources && source === key,
									onClick: () => {
										setSource(key);
										setAllSources(false);
										setSeries(void 0);
										setNotice("");
										setError("");
									},
									children: key === "guga" && branded ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("img", {
										src: theme === "dark" ? guga_logo_h_green_dark_default : guga_logo_h_green_default,
										alt: ""
									}) : sources[key]
								}, key))
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "guga-model-search",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, { name: "search" }),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
										ref: search,
										type: "search",
										"aria-label": "搜索模型或分组",
										placeholder: "搜索模型、分组或倍率",
										value: query,
										onChange: (event) => changeQuery(event.target.value)
									}),
									query && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										"aria-label": "清空搜索",
										onClick: () => {
											changeQuery("");
											search.current?.focus();
										},
										children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, { name: "close" })
									})
								]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
								type: "button",
								className: "guga-model-refresh",
								"aria-label": "刷新目录",
								title: "刷新目录",
								disabled: refreshing || busy,
								onClick: () => void refresh(),
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, { name: "refresh" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: refreshing ? "刷新中" : "刷新目录" })]
							})
						]
					}),
					(error || state.error) && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						role: "alert",
						className: "guga-model-note",
						children: error || state.error
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "guga-model-columns",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("nav", {
							"aria-label": "模型系列",
							children: [
								searching && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
									type: "button",
									"aria-pressed": allSources,
									onClick: () => {
										setAllSources(true);
										setSeries(void 0);
									},
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "全部来源" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("small", { children: sections.length })]
								}),
								category("全部模型", counts[source]),
								categories.map(([name, { count }]) => category(name, count, name))
							]
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "guga-model-list",
							ref: list,
							role: "group",
							"aria-label": "模型与分组",
							children: [
								visible.map((section) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: "guga-model-heading",
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("strong", { children: [section.name, section.capacity && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "guga-model-window",
										title: "上下文窗口 " + section.capacity,
										children: section.capacity
									})] }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("small", { children: allSources ? sources[section.source] : section.rows.length + (section.source === "guga" ? " 个分组" : " 个来源") })]
								}), section.rows.map((row) => {
									const active = selected(row, selection);
									const title = row.title;
									const badge = section.capacity ? row.rate : row.badge;
									return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
										type: "button",
										className: "guga-model-row",
										title,
										"aria-label": title + (row.badge ? " " + row.badge : ""),
										"aria-pressed": active,
										disabled: busy,
										onClick: () => active ? close(true) : void choose({
											provider: row.provider.id,
											model: row.model.id
										}),
										children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: section.name === row.name ? row.label : row.title }),
											badge && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("small", { children: badge }),
											active && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, { name: "check" })
										]
									}, row.id);
								})] }, section.key)),
								!visible.length && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
									className: "guga-model-note guga-model-empty",
									role: "status",
									children: refreshing || state.status === "loading" && !routes.length ? "正在加载模型…" : searching ? sections.length ? "其他来源有匹配项，请查看「全部来源」。" : "没有匹配的模型" : source === "official" || source === "custom" ? "暂无可用模型，请在 DSH 设置中配置。" : "暂无模型，请点「刷新目录」。"
								}),
								state.failures.filter((failure) => allSources || sourceOf(failure.id) === source).map((failure) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
									className: "guga-model-note",
									children: [
										failure.name,
										"：",
										failure.message
									]
								}, failure.id))
							]
						})]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "guga-model-footer",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "guga-model-status",
							role: "status",
							title: current?.title,
							children: notice || (current ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("i", {}), current.name] }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: current.label })] }) : selection && state.routable === false ? "当前模型不可用" : "请选择模型")
						}), current && (staleEffort || !!levels?.efforts.length) && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
							className: "guga-model-effort",
							children: ["推理力度", /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("select", {
								"aria-label": "推理力度",
								value: effort ?? "",
								disabled: busy,
								onChange: (event) => void choose({
									provider: current.provider.id,
									model: current.model.id,
									...event.target.value && { reasoningEffort: event.target.value }
								}),
								children: [
									staleEffort && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
										value: effort,
										disabled: true,
										children: "重选力度"
									}),
									!levels?.defaultEffort && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
										value: "",
										children: "默认"
									}),
									levels?.efforts.filter((item) => !hideOff || item.id !== "off" || item.id === levels.defaultEffort).map((item) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
										value: item.id,
										children: item.name
									}, item.id))
								]
							})]
						})]
					})
				]
			});
		}
		// src/client/index.ts
		const inject = ["slots"];
		function apply(ctx) {
			const slots = ctx.get("slots");
			slots.inject("settings.section", () => slots.register({
				name: "settings.section",
				id: "guga",
				order: -5,
				label: DISPLAY_NAME
			}, GugaConnection));
			slots.inject("settings.section.icon", () => slots.register({
				name: "settings.section.icon",
				id: "guga"
			}, Emblem));
			ctx.inject([
				"slots",
				"modelDirectories",
				"sessions",
				"remote",
				"remote.session",
				"locale"
			], (scope) => {
				const slots = scope.get("slots");
				const sessions = scope.get("sessions");
				slots.inject("conversation.input.overlay", () => slots.register({
					name: "conversation.input.overlay",
					id: "guga-prediction",
					inject(sessionId) {
						const id = sessionId;
						return { directory: scope.modelDirectories.directoryFor(id).store };
					}
				}, PredictionOverlay));
				slots.inject("conversation.input.model", () => mountModelOverride(slots, () => slots.register({
					name: "conversation.input.model",
					priority: -10,
					inject(sessionId) {
						const id = sessionId;
						const address = sessions.subagentAddress(id);
						const available = address === void 0 || address.mode === "continuable" && typeof scope.get("remote.subagents")?.selectModelByUser === "function";
						const directory = scope.modelDirectories.directoryFor(id);
						return {
							available,
							directory: directory.store,
							resolveText: (text) => scope.locale.resolveText?.(text) ?? "",
							async load(refreshNative) {
								if (!available) return;
								if (refreshNative && typeof scope.modelDirectories.refreshCatalog === "function") await scope.modelDirectories.refreshCatalog();
								else await directory.load();
							},
							select: (selection) => available ? directory.select(selection) : Promise.resolve(void 0)
						};
					}
				}, ModelMenu)));
			});
		}
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
