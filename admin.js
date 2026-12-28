// The console: players, their saves, and the figures of the game. Everything a
// phone sent (names, devices, summaries) is written as text, never as HTML.

import { NAMES } from "./names.js";
import * as service from "./service.js";
import { language, t } from "./texts.js";

const main = document.getElementById("main");
const sheet = document.getElementById("player");
const names = NAMES[language];
let place = "players";
let search = "";
let sort = "seen"; // As admin_players takes it: seen, joined, visits, time, renown.
let offset = 0;
let version = ""; // The opinions and beginnings of one version of the game, or of all of them.
let waiting = 0; // Daily runs set aside that nobody has judged yet.
let reported = 0; // Names reported that nobody has looked at yet.
let asked = 0; // Goes up at each search: a late answer to an older one is dropped.

function el(tag, options = {}, ...children) {
	const node = document.createElement(tag);
	for (const [key, value] of Object.entries(options)) {
		if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
		else if (key === "class") node.className = value;
		else if (key in node && key !== "list") node[key] = value;
		else node.setAttribute(key, value);
	}
	node.append(...children.flat().filter((child) => child !== null && child !== undefined));
	return node;
}

const words = {
	offline: t("The service is not answering. Try again in a moment."),
	too_many: t("Too many tries. Wait a minute."),
	invalid_credentials: t("Wrong email or password."),
	mfa_verification_failed: t("Wrong code, or too late: try the next one."),
	mfa_challenge_expired: t("Wrong code, or too late: try the next one."),
	session: t("Your session has ended. Sign in again."),
	PGRST202: t("The database does not know this yet: run server/schema.sql again in its SQL editor."),
	is_admin: t("An administrator is not deleted nor given a new password from here."),
};
const reason = (error) => words[error.message] ?? words.offline;

const number = (value) => Number(value ?? 0).toLocaleString(language);
const day = (value) => new Date(value).toLocaleDateString(language, { day: "numeric", month: "short", year: "numeric" });
const moment = (value) => new Date(value).toLocaleString(language, { dateStyle: "medium", timeStyle: "short" });

// Days are whole UTC days since 1970, as the game and the service count them.
const dayName = (value) => new Date(value * 864e5).toLocaleDateString(language, { timeZone: "UTC", day: "numeric", month: "short" });

function duration(seconds) {
	const minutes = Math.round(Number(seconds ?? 0) / 60);
	if (!minutes) return seconds > 0 ? t("under 1 min") : "—";
	return minutes < 60 ? t("{0} min", minutes) : t("{0} h {1}", number(Math.floor(minutes / 60)), String(minutes % 60).padStart(2, "0"));
}

const over = (total, count) => (Number(count) ? Number(total) / Number(count) : 0);

function ago(value) {
	const minutes = Math.max(0, (Date.now() - new Date(value)) / 60000);
	if (minutes < 2) return t("just now");
	if (minutes < 60) return t("{0} min ago", Math.floor(minutes));
	if (minutes < 60 * 48) return t("{0} h ago", Math.floor(minutes / 60));
	return t("{0} days ago", Math.floor(minutes / 1440));
}

const ended = (error) => ["session", "second_factor", "not_admin"].includes(error.message);

// Back to the door, saying why.
async function leave() {
	sheet.close();
	await service.signOut();
	gate(words.session);
}

// Runs an action of a button: no double click, and its refusal is said.
async function run(button, message, action) {
	button.disabled = true;
	message.textContent = "";
	try {
		await action();
	} catch (error) {
		if (!(error instanceof service.Refused)) throw error;
		if (ended(error)) await leave();
		else message.textContent = reason(error);
	} finally {
		button.disabled = false;
	}
}

const alertLine = () => el("p", { class: "error", role: "alert" });

// Signing in ---------------------------------------------------------------------

function gate(said = "") {
	const message = alertLine();
	message.textContent = said;
	const email = el("input", { type: "email", autocomplete: "username", required: true });
	const password = el("input", { type: "password", autocomplete: "current-password", required: true });
	const button = el("button", { class: "main", type: "submit" }, t("Sign in"));
	main.replaceChildren(el("form", { class: "gate", onsubmit: (event) => {
		event.preventDefault();
		run(button, message, async () => {
			await service.signIn(email.value.trim(), password.value);
			await enter();
		});
	} }, el("h1", {}, "Boss Rusher"), el("label", {}, t("Email"), email), el("label", {}, t("Password"), password), button, message));
	email.focus();
}

async function enter() {
	const me = await service.call("admin_me");
	if (!me.admin) {
		await service.signOut();
		gate(t("This account does not open the console."));
	} else if (!me.second_factor) {
		await secondStep(await service.factor());
	} else {
		frame();
		show();
		// How many runs and names wait is said from the start, whatever the tab.
		service.call("admin_runs", {}).then((data) => {
			waiting = data.waiting.length;
			document.getElementById("runs-tab")?.replaceChildren(runsLabel());
		}, () => {});
		service.call("admin_names", {}).then((data) => {
			reported = data.waiting.length;
			document.getElementById("names-tab")?.replaceChildren(namesLabel());
		}, () => {});
	}
}

async function secondStep(id) {
	const message = alertLine();
	const code = el("input", { inputMode: "numeric", autocomplete: "one-time-code", pattern: "[0-9]{6}", maxLength: 6, required: true });
	const button = el("button", { class: "main", type: "submit" }, t("Open the console"));
	let intro = [el("h2", {}, t("Second step")), el("p", {}, t("Type the six digits shown by your authenticator app."))];
	if (!id) {
		const fresh = await service.enroll();
		id = fresh.id;
		const picture = fresh.totp.qr_code.startsWith("data:") ? fresh.totp.qr_code : "data:image/svg+xml;utf-8," + encodeURIComponent(fresh.totp.qr_code);
		intro = [el("h2", {}, t("First time here: protect the console")),
			el("p", {}, t("Scan this code with an authenticator app (Google Authenticator, Aegis…), then type the six digits it shows.")),
			el("img", { src: picture, alt: "" }), el("p", { class: "key" }, t("Or type this key in the app: {0}", fresh.totp.secret))];
	}
	main.replaceChildren(el("form", { class: "gate", onsubmit: (event) => {
		event.preventDefault();
		run(button, message, async () => {
			await service.verify(id, code.value.trim());
			await enter();
		});
	} }, intro, el("label", {}, t("Six digits"), code), button, message));
	code.focus();
}

// Frame ----------------------------------------------------------------------------

let content;

const runsLabel = () => (waiting ? t("Runs ({0})", number(waiting)) : t("Runs"));
const namesLabel = () => (reported ? t("Names ({0})", number(reported)) : t("Names"));

function frame() {
	content = el("div");
	const tab = (key, label) => el("button", { type: "button", id: key + "-tab", "aria-current": place === key ? "page" : "false", onclick: () => {
		place = key;
		frame();
		show();
	} }, label);
	main.replaceChildren(
		el("div", { class: "bar" }, el("h1", {}, "Boss Rusher"), tab("players", t("Players")), tab("runs", runsLabel()), tab("names", namesLabel()), tab("figures", t("Figures")), tab("opinions", t("Opinions")), tab("beginnings", t("Beginnings")),
			el("button", { type: "button", onclick: async () => {
				await service.signOut();
				gate();
			} }, t("Sign out"))),
		content);
}

function show() {
	return { players: showPlayers, runs: showRuns, names: showNames, figures: showFigures, opinions: showOpinions, beginnings: showBeginnings }[place]();
}

// Asks the service, then draws; a refusal takes the place of what was to come.
async function draw(name, body, paint) {
	const turn = ++asked;
	const target = content;
	try {
		const data = await service.call(name, body);
		if (turn === asked && target === content) paint(data);
	} catch (error) {
		if (!(error instanceof service.Refused)) throw error;
		if (ended(error)) await leave();
		else if (turn === asked) {
			target.append(el("p", { class: "error", role: "alert" }, reason(error)));
		}
	}
}

// Players ---------------------------------------------------------------------------

function showPlayers() {
	const list = el("div");
	let wait;
	const field = el("input", { type: "search", value: search, placeholder: t("Name or email"), "aria-label": t("Name or email"), oninput: () => {
		clearTimeout(wait);
		wait = setTimeout(() => {
			search = field.value;
			offset = 0;
			fill();
		}, 250);
	} });
	const fill = () => draw("admin_players", { p_search: search, p_offset: offset, p_sort: sort }, (data) => list.replaceChildren(...playerList(data, fill)));
	content.replaceChildren(el("div", { class: "search" }, field), list);
	fill();
}

function playerList(data, again) {
	if (!data.players.length) return [el("p", {}, t("Nobody found."))];
	const rows = data.players.map((one) => {
		const summary = one.summary ?? {};
		return el("tr", { class: "open", onclick: () => openPlayer(one.user_id) },
			el("td", {}, el("button", { type: "button", class: "link" }, one.name || t("No name yet")), one.blocked ? el("span", { class: "tag" }, t("Blocked")) : null, el("span", { class: "under" }, one.email)),
			el("td", { title: moment(one.created_at) }, day(one.created_at)),
			el("td", { title: moment(one.seen_at) }, ago(one.seen_at)),
			el("td", { class: "number" }, number(one.visits)),
			el("td", { class: "number" }, duration(one.play_seconds)),
			el("td", { class: "number" }, number(one.renown)),
			el("td", { class: "number" }, number(summary.beaten)),
			el("td", { class: "number" }, one.summary ? number(Math.max(1, ...Object.values(summary.worlds ?? {}).map(Number))) : "—"),
			el("td", {}, one.game_version || "—"));
	});
	const by = (key, label) => el("button", { type: "button", class: "sort", "aria-pressed": sort === key ? "true" : "false", title: t("Sort"), onclick: () => {
		sort = key;
		offset = 0;
		again();
	} }, label);
	const step = (label, to, possible) => el("button", { type: "button", disabled: !possible, onclick: () => {
		offset = to;
		again();
	} }, label);
	return [
		table([t("Player"), by("joined", t("Created")), by("seen", t("Last seen")), [by("visits", t("Visits"))], [by("time", t("Play time"))], [by("renown", t("Renown"))], [t("Bosses beaten")], [t("Best level")], t("Version")], rows),
		el("div", { class: "pages" }, el("span", {}, data.total === 1 ? t("1 player") : t("{0} players", number(data.total))),
			data.total > 50 ? [step(t("Previous"), offset - 50, offset > 0), step(t("Next"), offset + 50, offset + 50 < data.total)] : []),
	];
}

// A heading in brackets is a column of numbers.
function table(headings, rows) {
	return el("div", { class: "scroll" }, el("table", {},
		el("thead", {}, el("tr", {}, headings.map((one) => Array.isArray(one) ? el("th", { class: "number" }, one[0]) : el("th", {}, one)))),
		el("tbody", {}, rows)));
}

async function openPlayer(id, said = "") {
	let one;
	try {
		one = await service.call("admin_player", { p_player: id });
	} catch (error) {
		if (!(error instanceof service.Refused)) throw error;
		if (ended(error)) await leave();
		else content.prepend(el("p", { class: "error", role: "alert" }, reason(error)));
		return;
	}
	const message = alertLine();
	const good = el("p", { class: "good", role: "status" }, said);
	const question = el("div", { hidden: true, class: "ask" });
	// Anything that cannot be taken back lightly is asked twice.
	const ask = (text, action, danger = true) => {
		const yes = el("button", { type: "button", class: danger ? "danger" : "main", onclick: () => run(yes, message, async () => {
			await action();
			question.hidden = true;
		}) }, t("Yes"));
		question.replaceChildren(el("p", {}, text), el("div", { class: "row" }, yes, el("button", { type: "button", onclick: () => (question.hidden = true) }, t("No"))));
		question.hidden = false;
		good.textContent = message.textContent = "";
		question.scrollIntoView({ block: "nearest" });
	};
	const button = (label, action, kind = "") => el("button", { type: "button", class: kind, onclick: action }, label);
	const download = (history = null) => async (event) => run(event.target, message, async () => {
		const text = await service.openSave(await service.call("admin_save", { p_player: id, p_history: history }));
		const link = el("a", { href: URL.createObjectURL(new Blob([text], { type: "application/json" })), download: `${one.name || "player"}.json` });
		link.click();
		setTimeout(() => URL.revokeObjectURL(link.href), 10000);
	});
	const save = one.save;
	sheet.replaceChildren(el("div", { class: "sheet" },
		el("header", {}, el("div", {}, el("h2", {}, one.name || (one.name_removed ? t("Name taken away") : t("No name yet"))), one.blocked ? el("span", { class: "tag" }, t("Blocked")) : null, el("p", { class: "small" }, one.email),
			el("p", { class: "small" }, t("Version {0}", one.game_version || t("unknown")))), button(t("Close"), () => sheet.close())),
		good, message, question,
		el("section", {}, el("h3", {}, t("Activity")),
			list([[t("Created"), moment(one.created_at)], [t("Last seen"), moment(one.seen_at)], [t("Last password typed"), one.last_sign_in_at ? moment(one.last_sign_in_at) : "—"],
				[t("Visits"), number(one.visits)], [t("Play time"), duration(one.play_seconds)], [t("Length of a visit"), duration(over(one.play_seconds, one.visits))]]),
			chart(t("Play time per day"), lastDays(one.days), (of) => of.seconds, minutes)),
		el("section", {}, el("h3", {}, t("Daily challenge")),
			list([[t("Renown"), number(one.standing.renown)], [t("Place"), one.standing.place ? number(one.standing.place) : "—"],
				...(Number.isInteger(one.standing.league) ? [[t("League"), leagueName(one.standing.league)]] : []),
				...(one.standing.week ? [[t("Last week played"), t("{0} of {1}", one.standing.week.place, one.standing.week.players)]] : [])]),
			one.daily.length ? table([t("Day"), [t("Bosses")], [t("Time")], t("Class"), [t("Place")], [t("Points")]], one.daily.map((run) => el("tr", {},
				el("td", {}, dayName(run.day)), el("td", { class: "number" }, number(run.beaten) + (run.wound ? ` + ${run.wound} %` : "")), el("td", { class: "number" }, clock(run.time_ms)), el("td", {}, names.classes[run.class_id] ?? "—"),
				el("td", { class: "number" }, run.place ? t("{0} of {1}", run.place, run.players) : run.aside ? t("set aside") : t("not over")), el("td", { class: "number" }, run.points ? "+" + run.points : "—")))) : el("p", {}, t("Never played it."))),
		el("section", {}, el("h3", {}, t("Progress")), save ? [
			facts(save.summary),
			el("div", { class: "row" }, el("span", { class: "small" }, t("Saved {0} from {1}", moment(save.saved_at * 1000), save.device || "?")), button(t("Download this save"), download()))] : el("p", {}, t("No online save."))),
		el("section", {}, el("h3", {}, t("Older saves")), one.history.length ? el("ul", { class: "older" }, one.history.map((old) => el("li", {},
			el("span", {}, moment(old.saved_at * 1000), el("span", { class: "small" }, ` — ${number(old.summary.fights)} ${t("Fights").toLowerCase()}, ${number(old.summary.pieces)} ${t("Pieces").toLowerCase()}`)),
			button(t("Give back"), () => ask(t("Give back the save of {0}? The one in place now is kept with the older ones.", moment(old.saved_at * 1000)), async () => {
				await service.call("admin_restore", { p_player: id, p_history: old.id });
				await openPlayer(id, t("Done. The phone takes it the next time the game opens."));
			}, false))))) : el("p", {}, t("None kept yet."))),
		el("section", {}, el("h3", {}, t("Account")), el("div", { class: "row" },
			button(t("New password"), () => ask(t("Make a new password? The old one stops working and the player has to sign in again."), async () => {
				good.textContent = t("Give this password to the player. It is shown only once: {0}", await service.call("admin_new_password", { p_player: id }));
			})),
			one.name && "name_removed" in one ? button(t("Take the name away"), () => ask(removal(one.name), async () => {
				await service.call("admin_name", { p_player: id, p_fine: false });
				await openPlayer(id, t("Done. The player is told, and chooses another name."));
				show();
			})) : null,
			one.blocked ? button(t("Unblock"), (event) => run(event.target, message, async () => {
				await service.call("admin_block", { p_player: id, p_blocked: false });
				await openPlayer(id);
				show();
			})) : button(t("Block"), () => ask(t("Block this player? They keep playing on their phone, but nothing is saved online any more."), async () => {
				await service.call("admin_block", { p_player: id, p_blocked: true });
				await openPlayer(id);
				show();
			})),
			button(t("Delete"), () => ask(t("Delete this account, its name and all its online saves? This cannot be undone."), async () => {
				await service.call("admin_delete", { p_player: id });
				sheet.close();
				show();
			}), "danger")))));
	if (!sheet.open) sheet.showModal();
}

// The ids of the worlds, as the game orders them; one it does not know comes last.
function inOrder(worlds) {
	const known = Object.keys(names.worlds).filter((id) => id in worlds);
	return [...known, ...Object.keys(worlds).filter((id) => !known.includes(id))];
}

function facts(summary) {
	const rows = [[t("Class"), names.classes[summary.class] ?? "—"], [t("Fights"), number(summary.fights)], [t("Bosses beaten"), number(summary.beaten)], [t("Pieces"), number(summary.pieces)],
		...inOrder(summary.worlds ?? {}).map((id) => [names.worlds[id] ?? id, t("Level {0}", number(summary.worlds[id]))])];
	return list(rows);
}

const list = (rows) => el("dl", { class: "facts" }, rows.map(([name, value]) => el("div", {}, el("dt", {}, name), el("dd", {}, value))));

function clock(milliseconds) {
	const seconds = Math.floor(milliseconds / 1000);
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

// Thirty days ending today, the ones without a visit included.
function lastDays(known) {
	const today = Math.floor(Date.now() / 864e5);
	return Array.from({ length: 30 }, (_, index) => known.find((one) => one.day === today - 29 + index) ?? { day: today - 29 + index, seconds: 0, visits: 0 });
}

// What a chart shows: whole things, or seconds told in minutes.
const things = { unit: 1, say: number, halves: [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 100000, 1e9] };
const minutes = { unit: 60, say: duration, halves: [5, 10, 15, 30, 60, 120, 180, 360, 720, 1e9] };

// One value a day, in columns. The scale tops at a round number, written once;
// a column says its day and its value under the pointer or the finger.
function chart(title, days, value, kind = things) {
	const values = days.map((one) => value(one) / kind.unit);
	const most = Math.max(...values);
	const top = kind.halves.find((one) => one * 2 >= most) * 2;
	const said = el("span", { class: "said", hidden: true });
	const plot = el("div", { class: "plot", onpointerleave: () => (said.hidden = true) },
		[1, .5].map((share) => {
			const line = el("span", { class: "line" }, el("span", {}, kind.say(top * share * kind.unit)));
			line.style.bottom = share * 100 + "%";
			return line;
		}),
		days.map((one, index) => {
			const mark = el("i");
			mark.style.height = (values[index] ? Math.max(values[index] / top * 100, 1.5) : 0) + "%";
			const say = () => {
				said.replaceChildren(el("b", {}, value(one) ? kind.say(value(one)) : "0"), " " + (index === days.length - 1 ? t("today, so far") : dayName(one.day)));
				said.hidden = false;
				said.style.left = (index + .5) / days.length * 100 + "%";
				said.style.transform = `translateX(${-(index + .5) / days.length * 100}%)`;
			};
			return el("span", { class: "day", onpointerenter: say, onpointerdown: say }, mark);
		}), said);
	return el("figure", { class: "chart" }, el("figcaption", {}, title), plot,
		el("div", { class: "ends" }, el("span", {}, dayName(days[0].day)), el("span", {}, t("today"))));
}

// Daily runs ----------------------------------------------------------------------------

const doubts = {
	old: t("No detail came with it: a version of the game before 0.15.0, or something else than the game."),
	detail: t("The detail does not tell the same run as the result."),
	gear: t("Pieces of a rank that this player's save has not reached."),
	pace: t("Bosses beaten faster than the best pieces of that rank can do."),
};
const shortDoubts = { old: t("No detail"), detail: t("Detail"), gear: t("Pieces"), pace: t("Too fast") };
const bosses = (run) => number(run.beaten) + (run.wound ? ` + ${run.wound} %` : "");
const runState = (run) => run.aside ? (run.judged_at ? t("Set aside by you") : t("Set aside")) : run.judged_at ? t("Counted by you") : t("Counts");

// Fights only hold the boss's id, without its world.
const bossNames = Object.fromEntries(Object.entries(names.bosses).map(([key, name]) => [key.split("/")[1], name]));

// "melee_ring_echo_A", or "melee_relic_moon": what the piece is, in words.
function pieceName(id) {
	const rest = String(id).split("_").slice(1);
	const whole = rest.join("_");
	if (names.lines[whole]) return names.lines[whole];
	const [slot, line, rank] = rest;
	return `${names.slots[slot] ?? slot} ${names.lines[line] ?? line} ${rank}`;
}

function showRuns() {
	draw("admin_runs", {}, (data) => {
		waiting = data.waiting.length;
		document.getElementById("runs-tab").replaceChildren(runsLabel());
		const lines = (runs, last, say) => table([t("Player"), t("Day"), [t("Bosses")], [t("Time")], t("Class"), [t("Usual best")], last], runs.map((run) => el("tr", { class: "open", onclick: () => openRun(run) },
			el("td", {}, el("button", { type: "button", class: "link" }, run.name || t("No name yet"))), el("td", {}, dayName(run.day)), el("td", { class: "number strong" }, bosses(run)), el("td", { class: "number" }, clock(run.time_ms)),
			el("td", {}, names.classes[run.class_id] ?? "—"), el("td", { class: "number" }, run.days ? number(run.usual) : "—"), el("td", {}, say(run)))));
		content.replaceChildren(
			el("section", { class: "block" }, el("h2", {}, t("Runs set aside")),
				el("p", {}, t("A run of the daily challenge that could not have been played as told. It is in no ranking and gives no renown until you say that it counts.")),
				data.waiting.length ? lines(data.waiting, t("Why"), (run) => shortDoubts[run.doubt] ?? run.doubt) : el("p", { class: "good" }, t("None to look at."))),
			el("section", { class: "block" }, el("h2", {}, t("The best runs of the week")),
				el("p", {}, t("They count. Open one that surprises you: a cheat that takes its time is only seen by a human eye.")),
				data.best.length ? lines(data.best, t("Place"), (run) => run.place ? String(run.place) : t("not over")) : el("p", {}, t("Nothing yet."))),
			data.judged.length ? el("section", { class: "block" }, el("h2", {}, t("What you decided")), lines(data.judged, t("Decision"), runState)) : "");
	});
}

function openRun(one) {
	const message = alertLine();
	const judge = (counts) => (event) => run(event.target, message, async () => {
		await service.call("admin_judge", { p_day: one.day, p_player: one.user_id, p_counts: counts });
		sheet.close();
		await showRuns();
	});
	const fights = Array.isArray(one.detail?.fights) ? one.detail.fights.filter(Array.isArray) : [];
	const pieces = Array.isArray(one.detail?.pieces) ? one.detail.pieces : [];
	sheet.replaceChildren(el("div", { class: "sheet" },
		el("header", {}, el("div", {}, el("h2", {}, one.name || t("No name yet")), el("p", { class: "small" }, t("Daily challenge of {0}", dayName(one.day)))),
			el("button", { type: "button", onclick: () => sheet.close() }, t("Close"))),
		message,
		one.doubt ? el("p", { class: "ask" }, doubts[one.doubt] ?? one.doubt) : null,
		list([[t("State"), runState(one)], [t("Bosses"), bosses(one)], [t("Time"), clock(one.time_ms)], [t("Class"), names.classes[one.class_id] ?? "—"],
			[t("Usual best"), one.days ? t("{0}, over {1} days", number(one.usual), number(one.days)) : t("first day")], [t("Points"), one.points ? "+" + one.points : "—"],
			[t("Version"), one.game_version || "—"], [t("Received"), moment(one.sent_at)]]),
		el("div", { class: "row" },
			one.aside || !one.judged_at ? el("button", { type: "button", class: one.aside ? "main" : "", onclick: judge(true) }, one.aside ? t("It counts") : t("Nothing wrong here")) : null,
			!one.aside || !one.judged_at ? el("button", { type: "button", class: "danger", onclick: judge(false) }, one.aside ? t("Leave it aside") : t("Set it aside")) : null,
			el("button", { type: "button", onclick: () => openPlayer(one.user_id) }, t("See the player"))),
		el("section", {}, el("h3", {}, t("Pieces worn")), el("p", {}, pieces.length ? pieces.map(pieceName).join(" · ") : "—")),
		el("section", {}, el("h3", {}, t("Fight by fight")), fights.length ? table([["#"], t("Boss"), [t("Time")], [t("Health left")], [t("Hits taken")]], fights.map((fight, index) => el("tr", {},
			el("td", { class: "number" }, String(index + 1)), el("td", {}, bossNames[fight[0]] ?? String(fight[0])), el("td", { class: "number" }, clock(Number(fight[1]))),
			el("td", { class: "number" }, `${Number(fight[2])} %`), el("td", { class: "number" }, number(fight[3]))))) : el("p", {}, t("No detail.")))));
	if (!sheet.open) sheet.showModal();
}

// Names reported -------------------------------------------------------------------------

const leagueName = (league) => names.leagues[league] ?? String(league);
const removal = (name) => t("Take “{0}” away? The player has to choose another name, and nobody can have this one again.", name);

function showNames() {
	draw("admin_names", {}, (data) => {
		reported = data.waiting.length;
		document.getElementById("names-tab").replaceChildren(namesLabel());
		const message = alertLine();
		const question = el("div", { hidden: true, class: "ask" });
		const judge = (one, fine) => (event) => run(event.target, message, async () => {
			await service.call("admin_name", { p_player: one.user_id, p_fine: fine });
			await showNames();
		});
		const ask = (one) => {
			question.replaceChildren(el("p", {}, removal(one.name)), el("div", { class: "row" },
				el("button", { type: "button", class: "danger", onclick: judge(one, false) }, t("Yes")), el("button", { type: "button", onclick: () => (question.hidden = true) }, t("No"))));
			question.hidden = false;
			question.scrollIntoView({ block: "nearest" });
		};
		content.replaceChildren(
			el("section", { class: "block" }, el("h2", {}, t("Names reported")),
				el("p", {}, t("Whoever reported a name no longer sees it; the others still do until you decide.")), message, question,
				data.waiting.length ? table([t("Name"), [t("Reports")], t("First report"), t("League"), ""], data.waiting.map((one) => el("tr", {},
					el("td", {}, el("button", { type: "button", class: "link", onclick: () => openPlayer(one.user_id) }, one.name)), el("td", { class: "number" }, number(one.reports)),
					el("td", { title: moment(one.first_at) }, ago(one.first_at)), el("td", {}, leagueName(one.league)),
					el("td", {}, el("div", { class: "row" }, el("button", { type: "button", onclick: judge(one, true) }, t("It may stay")), el("button", { type: "button", class: "danger", onclick: () => ask(one) }, t("Take it away"))))))) : el("p", { class: "good" }, t("None to look at."))),
			data.refused.length ? el("section", { class: "block" }, el("h2", {}, t("Names that nobody can have any more")),
				el("p", {}, data.refused.map((one) => one.name).join(" · "))) : "");
	});
}

// Figures ------------------------------------------------------------------------------

function showFigures() {
	draw("admin_stats", {}, (data) => {
		const megabytes = (data.saves_bytes / 1e6).toLocaleString(language, { maximumFractionDigits: 1 });
		const sum = (key) => data.days.reduce((total, one) => total + Number(one[key]), 0);
		const played = (one) => over(one.seconds, one.players);
		const length = (one) => over(one.seconds, one.visits);
		const numbers = [[t("Accounts"), number(data.players)], [t("Active today"), number(data.today)], [t("Active this week"), number(data.week)], [t("Active this month"), number(data.month)], [t("Room taken by the saves"), t("{0} MB of 500", megabytes)]];
		const averages = [[t("Play time per player and day"), duration(over(sum("seconds"), sum("players")))], [t("Length of a visit"), duration(over(sum("seconds"), sum("visits")))],
			[t("Share of the time in fights"), Math.round(over(sum("fight_seconds"), sum("seconds")) * 100) + " %"]];
		const figures = (rows) => el("dl", { class: "numbers" }, rows.map(([name, value]) => el("div", {}, el("dt", {}, name), el("dd", {}, value))));
		const bosses = data.bosses.map((one) => ({ ...one, fights: Number(one.victories) + Number(one.defeats) })).filter((one) => one.fights > 0)
			.map((one) => ({ ...one, lost: Number(one.defeats) / one.fights })).sort((a, b) => b.lost - a.lost || b.fights - a.fights);
		const worlds = Object.groupBy ? Object.groupBy(data.worlds, (one) => one.world) : data.worlds.reduce((all, one) => ({ ...all, [one.world]: [...(all[one.world] ?? []), one] }), {});
		content.replaceChildren(
			figures(numbers),
			el("section", { class: "block" }, el("h2", {}, t("The last thirty days")), figures(averages),
				el("div", { class: "charts" },
					chart(t("Active players"), data.days, (one) => one.players), chart(t("Visits"), data.days, (one) => one.visits),
					chart(t("Play time per player"), data.days, played, minutes), chart(t("Length of a visit"), data.days, length, minutes),
					chart(t("Players of the daily challenge"), data.days, (one) => one.daily), chart(t("New accounts"), data.days, (one) => one.joined)),
				el("p", {}, Number(data.back.joined) ? t("Of the {0} players who arrived between a week and two months ago, {1} came back the next day and {2} within the week.", number(data.back.joined), number(data.back.next_day), number(data.back.week)) : t("Who comes back after a week: known once the first players have been there that long.")),
				el("details", {}, el("summary", {}, t("Day by day, in a table")), table([t("Day"), [t("Active players")], [t("Visits")], [t("Play time per player")], [t("Length of a visit")], [t("Daily challenge")], [t("New accounts")]],
					[...data.days].reverse().map((one) => el("tr", {}, el("td", {}, dayName(one.day)), [number(one.players), number(one.visits), duration(played(one)), duration(length(one)), number(one.daily), number(one.joined)].map((text) => el("td", { class: "number" }, text)))))),
				el("p", { class: "small" }, t("A visit is the game opened; after half an hour away, the next one begins. Only the time with the game on the screen counts, and only players with an account. Days are UTC days."))),
			el("section", { class: "block" }, el("h2", {}, t("Which bosses win")), bosses.length ? table([t("Boss"), [t("Fought by")], [t("Victories")], [t("Defeats")], t("Lost")], bosses.map((one) => el("tr", {},
				bossCell(one.boss),
				el("td", { class: "number" }, number(one.players)), el("td", { class: "number" }, number(one.victories)), el("td", { class: "number" }, number(one.defeats)),
				el("td", {}, el("div", { class: "rate" }, el("span", {}, Math.round(one.lost * 100) + " %"), bar(one.lost)))))) : el("p", {}, t("Nothing yet."))),
			el("section", { class: "block" }, el("h2", {}, t("How far players are")), Object.keys(worlds).length ? table([t("World"), t("Players per highest level")], inOrder(worlds).map((id) => el("tr", {}, el("td", {}, names.worlds[id] ?? id), el("td", {}, columns(worlds[id]))))) : el("p", {}, t("Nothing yet."))),
			Array.isArray(data.leagues) ? el("section", { class: "block" }, el("h2", {}, t("Players per league")), el("dl", { class: "facts" }, data.leagues.map((count, league) => el("div", {}, el("dt", {}, leagueName(league)), el("dd", {}, number(count)))))) : "",
			el("section", { class: "block" }, el("h2", {}, t("Versions installed")), el("dl", { class: "facts" }, Object.entries(data.versions).map(([version, count]) => el("div", {}, el("dt", {}, version || t("unknown")), el("dd", {}, number(count)))))),
			el("p", { class: "small" }, t("Counted from what the phones send: good to balance the game, not a proof.")));
	});
}

// Opinions -----------------------------------------------------------------------------

// As the game's five buttons, from -2 to 2.
const scores = [["− −", t("Very bad")], ["−", t("Bad")], ["− / +", t("So-so")], ["+", t("Good")], ["+ +", t("Very good")]];
// The labels of the game (online/opinion_log.gd), what is wrong first.
const tags = { too_hard: t("Too hard"), too_easy: t("Too easy"), unfair: t("Unfair"), too_long: t("Too long"), attacks_unseen: t("Attacks hard to see"),
	breach_unseen: t("Open guard hard to see"), ugly: t("Ugly"), freeze: t("Freezes"), bug: t("Bug"), beautiful: t("Beautiful"), fun: t("Fun"), well_paced: t("Good rhythm") };
const praise = ["beautiful", "fun", "well_paced"];
const modes = { fight: t("Fight"), pilgrimage: t("Pilgrimage"), rush: "Boss Rush", daily: t("Daily challenge"), trial: t("Debug mode") };

// An average, always with its sign: "+0.8", "−1.2".
function signed(value) {
	if (value === null || value === undefined) return "—";
	const rounded = Math.round(Number(value) * 10) / 10;
	const text = Math.abs(rounded).toLocaleString(language, { minimumFractionDigits: 1 });
	return (rounded < 0 ? "−" : rounded > 0 ? "+" : "") + text;
}

const bossCell = (boss) => el("td", {}, names.bosses[boss] ?? boss, el("span", { class: "under" }, names.worlds[boss.split("/")[0]] ?? ""));

// How the answers share out, from the worst to the best, with their number.
function spread(counts) {
	return el("div", { class: "spread" }, counts.map((count, index) => {
		if (!Number(count)) return null;
		const part = el("i", { class: "score" + index, title: `${scores[index][1]} : ${number(count)}` }, number(count));
		part.style.flexGrow = count;
		return part;
	}));
}

const tagChip = (tag, count) => el("span", { class: praise.includes(tag) ? "chip fine" : "chip" }, (tags[tag] ?? tag) + (count ? " × " + number(count) : ""));

// The most given labels first.
const tagCounts = (counts) => el("div", { class: "chips" }, Object.entries(counts ?? {}).sort((a, b) => b[1] - a[1]).map(([tag, count]) => tagChip(tag, count)));

// Of one version, or of all; one chosen in another tab may have nothing here.
function versionChoice(versions, again) {
	const choice = el("select", { onchange: () => {
		version = choice.value;
		again();
	} }, el("option", { value: "" }, t("All versions")), [...new Set([...versions, ...(version ? [version] : [])])].map((one) => el("option", { value: one }, one || t("unknown"))));
	choice.value = version;
	return el("div", { class: "search" }, el("label", {}, t("Version"), choice));
}

const playerLink = (one) => el("td", {}, el("button", { type: "button", class: "link", onclick: () => openPlayer(one.user_id) }, one.name || t("No name yet")));
const opinionCell = (score) => el("td", { class: "opinion" }, el("i", { class: "score" + (Number(score) + 2) }), scores[Number(score) + 2][0]);

function showOpinions() {
	draw("admin_opinions", { p_version: version }, (data) => {
		const given = data.bosses.reduce((total, one) => total + Number(one.given), 0);
		content.replaceChildren(
			versionChoice(data.versions, showOpinions),
			el("section", { class: "block" }, el("h2", {}, t("What players think of the bosses")),
				el("p", {}, given === 1 ? t("1 opinion, the least liked boss first.") : t("{0} opinions, the least liked bosses first.", number(given))),
				given ? [el("ul", { class: "legend" }, scores.map(([sign, label], index) => el("li", {}, el("i", { class: "score" + index }), `${sign}  ${label}`))),
					table([t("Boss"), [t("Average")], t("Answers"), t("Labels"), [t("Players")], [t("After a victory")], [t("After a defeat")]], data.bosses.map((one) => el("tr", {},
						bossCell(one.boss), el("td", { class: "number strong" }, signed(one.average)), el("td", {}, spread(one.scores)), el("td", {}, tagCounts(one.tags)), el("td", { class: "number" }, number(one.players)),
						el("td", { class: "number" }, signed(one.after_victory)), el("td", { class: "number" }, signed(one.after_defeat)))))] : null,
				el("p", { class: "small" }, t("From −2 to +2, asked on the result of each fight. A player who fights the same boss often can answer often."))),
			data.words?.length ? el("section", { class: "block" }, el("h2", {}, t("What they say")), table([t("Opinion"), t("Boss"), t("Labels and comment"), t("Player"), [t("Level")], t("Result"), t("Version"), t("When")], data.words.map((one) => el("tr", {},
				opinionCell(one.score), bossCell(one.boss), el("td", { class: "words" }, el("div", { class: "chips" }, one.tags.map((tag) => tagChip(tag))), one.comment ? el("p", {}, one.comment) : null),
				playerLink(one), el("td", { class: "number" }, number(one.level)), el("td", {}, one.won ? t("Victory") : t("Defeat")), el("td", {}, one.game_version || "—"),
				el("td", { title: moment(one.given_at) }, ago(one.given_at)))))) : "",
			data.last.length ? el("section", { class: "block" }, el("h2", {}, t("The latest answers")), table([t("Opinion"), t("Boss"), t("Player"), [t("Level")], t("Result"), t("Mode"), t("Class"), t("Version"), t("When")], data.last.map((one) => el("tr", {},
				opinionCell(one.score), bossCell(one.boss), playerLink(one),
				el("td", { class: "number" }, number(one.level)), el("td", {}, one.won ? t("Victory") : t("Defeat")), el("td", {}, modes[one.mode] ?? one.mode),
				el("td", {}, names.classes[one.class_id] ?? "—"), el("td", {}, one.game_version || "—"), el("td", { title: moment(one.given_at) }, ago(one.given_at)))))) : "");
	});
}

// Beginnings ---------------------------------------------------------------------------

// The steps the game measures (online/first_steps.gd), in the order they come. The fights
// against the first boss follow, one after the other.
const stepNames = { open: t("Opens the game"), prologue_move: t("Prologue: walk"), prologue_dodge: t("Prologue: dodge"), prologue_breach: t("Prologue: the open guard"), prologue_free: t("Prologue: the end of the fight"),
	prologue_title: t("Prologue: the title"), tutorial_move: t("Tutorial: walk"), tutorial_range: t("Tutorial: range"), tutorial_dodge: t("Tutorial: dodge"), tutorial_combo: t("Tutorial: multiplier"),
	tutorial_breach: t("Tutorial: the breach"), tutorial_decor: t("Tutorial: the clock"), tutorial_finish: t("Tutorial: the dummy") };
const hows = { done: t("done"), timeout: t("passed by itself"), left: t("left"), won: t("Victory"), lost: t("Defeat"), "": "" };

function median(values) {
	const sorted = values.map(Number).sort((a, b) => a - b);
	if (!sorted.length) return null;
	const middle = sorted.length >> 1;
	return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

const spell = (seconds) => (seconds === null ? "—" : seconds < 90 ? t("{0} s", number(Math.round(seconds))) : duration(seconds));
const isFight = (step) => step.step.startsWith("fight_");
const stepName = (step) => (isFight(step) ? t("Fight: {0}", bossName(step.step.slice(6))) : stepNames[step.step] ?? step.step);

// A fight names its boss without the world, as the game does.
function bossName(id) {
	const key = Object.keys(names.bosses).find((one) => one.endsWith("/" + id));
	return key ? names.bosses[key] : id;
}

function showBeginnings() {
	draw("admin_beginnings", { p_version: version }, (data) => {
		const all = data.beginnings;
		const won = all.filter((one) => one.over);
		const fights = all.map((one) => one.steps.filter(isFight));
		const falls = fights.map((some) => some.filter((step) => step.how === "lost").length);
		const steps = Object.keys(stepNames).map((step) => {
			const seen = all.map((one) => one.steps.filter((each) => each.step === step)).filter((some) => some.length);
			const told = seen.flat();
			return { step, players: seen.length, time: median(told.map((each) => each.s)), alone: told.filter((each) => each.how === "timeout").length, left: told.filter((each) => each.how === "left").length,
				last: all.filter((one) => !one.over && one.steps.at(-1).step === step).length };
		}).filter((one) => one.players);
		const fact = (label, value) => el("div", {}, el("dt", {}, label), el("dd", {}, value));
		content.replaceChildren(
			versionChoice(data.versions, showBeginnings),
			el("section", { class: "block" }, el("h2", {}, t("How new players begin")),
				all.length ? el("dl", { class: "facts" },
					fact(t("Beginnings"), number(all.length)), fact(t("First boss beaten"), `${number(won.length)} (${Math.round(over(won.length, all.length) * 100)} %)`),
					fact(t("Defeats before it, on average"), won.length ? over(all.reduce((total, one, index) => total + (one.over ? falls[index] : 0), 0), won.length).toLocaleString(language, { maximumFractionDigits: 1 }) : "—"),
					fact(t("Won at the first try"), number(all.filter((one, index) => one.over && !falls[index]).length)),
					fact(t("Stopped after a defeat"), number(all.filter((one) => !one.over && one.steps.at(-1).how === "lost").length))) : el("p", {}, t("Nothing yet."))),
			steps.length ? el("section", { class: "block" }, el("h2", {}, t("Step by step")), table([t("Step"), [t("Players")], [t("Usual time")], [t("Passed by itself")], [t("Left")], [t("Not seen since")]], steps.map((one) => el("tr", {},
				el("td", {}, stepNames[one.step]), el("td", { class: "number" }, number(one.players)), el("td", { class: "number" }, one.step === "open" ? "—" : spell(one.time)),
				el("td", { class: "number" }, number(one.alone)), el("td", { class: "number" }, number(one.left)), el("td", { class: "number strong" }, number(one.last)))))) : "",
			all.length ? el("section", { class: "block" }, el("h2", {}, t("One by one")), all.slice(0, 40).map((one) => el("details", {},
				el("summary", {}, `${one.name || t("No name yet")} · ${ago(one.started_at)} · ${one.game_version || t("unknown")} · ${one.over ? t("First boss beaten") : t("last seen: {0}", stepName(one.steps.at(-1)))}`),
				el("p", { class: "small" }, one.device || ""),
				table([t("Step"), [t("Time")], t("Result")], one.steps.map((step) => el("tr", {}, el("td", {}, stepName(step)), el("td", { class: "number" }, step.step === "open" ? "—" : spell(Number(step.s))),
					el("td", {}, (hows[step.how] ?? step.how) + (step.how === "lost" && step.left !== undefined ? ` (${t("boss at {0} %", step.left)})` : "")))))))) : "",
			el("p", { class: "small" }, t("Only new players who make an account are counted, even later: those who give up before it are never heard. The last two hundred.")));
	});
}

function bar(share) {
	const node = el("i");
	node.style.width = Math.round(share * 100) + "%";
	return node;
}

function columns(levels) {
	const most = Math.max(...levels.map((one) => one.players));
	return el("div", { class: "levels" }, Array.from({ length: 12 }, (_, index) => {
		const count = levels.find((one) => Number(one.level) === index + 1)?.players ?? 0;
		const node = el("i", { title: t("Level {0}", index + 1) });
		node.style.height = (count / most) * 34 + "px";
		return el("span", {}, count ? String(count) : "", node, String(index + 1));
	}));
}

// ------------------------------------------------------------------------------------------

document.title = "Boss Rusher — " + t("Console");
if (!service.isSet()) main.replaceChildren(el("p", { class: "gate" }, t("The online service is not set up yet: fill in site/config.js.")));
else if (service.hasSession()) enter().catch((error) => gate(error instanceof service.Refused ? reason(error) : ""));
else gate();
