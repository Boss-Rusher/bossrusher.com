// Read before the page is drawn. The home page has one address a language: whoever
// arrives there from elsewhere with a browser in French is sent to the French one.
// Links inside the site are followed as they are, so the other language stays a click away.
document.documentElement.classList.add("js");
if (location.pathname === "/" || location.pathname === "/index.html") {
	const asked = new URLSearchParams(location.search).get("lang");
	const inside = document.referrer.startsWith(location.origin + "/");
	if (asked ? asked === "fr" : !inside && (navigator.language || "").toLowerCase().startsWith("fr")) {
		location.replace("/fr/" + location.hash);
	}
}
