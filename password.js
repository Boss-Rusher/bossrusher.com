// A forgotten password: a code by mail, then a new password. A code and not a
// link, which some mail services open by themselves and use up.

import * as service from "./service.js";
import { t } from "./texts.js";
import "./page.js";

service.keepNothing();

const get = (id) => document.getElementById(id);
const words = {
	otp_expired: t("Wrong code, or too old. Check it, or ask for another."),
	too_many: t("Too many tries. Wait a minute."),
	over_email_send_rate_limit: t("Too many tries. Wait a minute."),
	same_password: t("This is already your password: sign in with it."),
	weak_password: t("Choose a longer or less common password."),
	insufficient_aal: t("This account is protected by a second code: its password is not changed here."),
	email_address_invalid: t("This email address does not look right."),
	validation_failed: t("This email address does not look right."),
	offline: t("The service is not answering. Try again in a moment."),
};
const reason = (error) => words[error.message] ?? t("That did not work. Write to the address below.");
// The code is good once: when only the password is refused, the session it gave
// serves for the next try.
let opened = false;

function show(step) {
	for (const id of ["ask", "change", "done"]) get(id).hidden = id !== step;
	get(step).querySelector("h2").focus();
}

function say(form, message) {
	const line = form.querySelector(".error");
	line.textContent = message;
	line.hidden = !message;
}

// One thing at a time, however often the button is tapped.
let working = false;
async function attempt(form, work) {
	if (working) return;
	working = true;
	say(form, "");
	const buttons = document.querySelectorAll("button");
	for (const button of buttons) button.disabled = true;
	try {
		await work();
	} catch (error) {
		if (!(error instanceof service.Refused)) throw error;
		say(form, reason(error));
	} finally {
		working = false;
		for (const button of buttons) button.disabled = false;
	}
}

function lock(done) {
	opened = done;
	get("code").disabled = done;
}

function toCode(sent) {
	const email = get("email").value.trim();
	get("sent-to").textContent = sent ? t("If {0} has an account, a code has just been sent there.", email) : email;
	get("code").value = "";
	lock(false);
	say(get("change-form"), "");
	show("change");
	get("code").focus();
}

get("ask-form").addEventListener("submit", (event) => {
	event.preventDefault();
	attempt(event.target, async () => {
		await service.askForCode(get("email").value.trim());
		toCode(true);
	});
});

get("have-code").addEventListener("click", () => {
	if (get("email").reportValidity()) toCode(false);
});

get("again").addEventListener("click", () => {
	service.keepNothing();
	show("ask");
});

get("seen").addEventListener("change", (event) => {
	get("password").type = event.target.checked ? "text" : "password";
});

get("change-form").addEventListener("submit", (event) => {
	event.preventDefault();
	attempt(event.target, async () => {
		if (!opened) {
			await service.useCode(get("email").value.trim(), get("code").value.replace(/\D/g, ""));
			lock(true);
		}
		try {
			await service.changePassword(get("password").value);
		} catch (error) {
			if (error.message === "session") lock(false);
			throw error.message === "session" ? new service.Refused("otp_expired") : error;
		}
		get("password").value = "";
		show("done");
		// Whoever knew the old password is signed out everywhere.
		await service.signOut("global");
	});
});
