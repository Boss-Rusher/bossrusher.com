// The way in, only while testers are wanted (config.js): a message with what the
// list of the Play Console asks for, ready to be filled in.

import { CONTACT, TESTERS } from "./config.js";
import { t } from "./texts.js";

if (TESTERS.wanted && CONTACT.email) {
	const lines = [t("My Google address, the one of my Play Store:"), "", t("My phone:"), ""];
	const join = document.getElementById("join");
	join.href = "mailto:" + CONTACT.email + "?subject=" + encodeURIComponent(t("Boss Rusher: I want to test")) + "&body=" + encodeURIComponent(lines.join("\r\n"));
	join.hidden = false;
	document.getElementById("full").hidden = true;
}
