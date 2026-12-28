// What moves on the pages that show the game: films that play only where they are
// seen, the lesson of the fight, the torch over the sixty-four faces, the embers.
// Without this file every word and every picture is still there.

const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const thrifty = Boolean(navigator.connection?.saveData);
const all = (query, from = document) => [...from.querySelectorAll(query)];
const watch = (nodes, tell, options) => {
	const eye = new IntersectionObserver((seen) => seen.forEach((one) => tell(one.target, one.isIntersecting, eye)), options);
	nodes.forEach((node) => eye.observe(node));
};

// Films. One button stops them all; they begin stopped for whoever asked for calm or saves data.
let moving = !calm && !thrifty;
const wanted = new Set();
const play = (film) => film.play().catch(() => {});
function want(film, yes) {
	if (yes) wanted.add(film); else wanted.delete(film);
	if (yes && moving) play(film); else film.pause();
}
for (const film of all("video")) film.addEventListener("playing", () => film.classList.contains("on") || film.dataset.step || film.classList.add("on"));
watch(all("video[data-film]"), (film, seen) => want(film, seen), { threshold: .3 });

const button = document.getElementById("films");
function tellButton() {
	button.classList.toggle("off", !moving);
	button.ariaLabel = button.title = moving ? button.dataset.stop : button.dataset.start;
}
if (document.querySelector("video, .torch")) {
	button.hidden = false;
	tellButton();
	button.addEventListener("click", () => {
		moving = !moving;
		tellButton();
		wanted.forEach((film) => moving ? play(film) : film.pause());
	});
}

// The lesson: the step read is the one shown.
const steps = all(".steps li");
if (steps.length) {
	const films = all(".stage video");
	let shown = "";
	let near = false;
	const show = (number) => {
		shown = number;
		steps.forEach((step) => step.classList.toggle("on", step.dataset.step === number));
		films.forEach((film) => {
			const on = film.dataset.step === number;
			if (on && !film.classList.contains("on")) film.currentTime = 0;
			film.classList.toggle("on", on);
			want(film, on && near);
		});
	};
	show("1");
	watch(steps, (step, seen) => seen && step.dataset.step !== shown && show(step.dataset.step), { rootMargin: "-55% 0px -44% 0px" });
	watch([document.querySelector(".stage")], (stage, seen) => {
		near = seen;
		if (seen) films.forEach((film) => { film.poster ||= film.dataset.poster; });
		show(shown);
	}, { rootMargin: "20% 0px" });
}

// Under a mouse, a blade shows its boss coming in.
if (matchMedia("(hover: hover)").matches) {
	for (const blade of all(".blade")) {
		const film = blade.querySelector("video");
		const enter = () => { film.currentTime = 0; want(film, true); };
		const leave = () => { want(film, false); film.classList.remove("on"); };
		blade.addEventListener("pointerenter", enter);
		blade.addEventListener("focus", enter);
		blade.addEventListener("pointerleave", leave);
		blade.addEventListener("blur", leave);
	}
}

// What appears as one goes down.
watch(all(".cut, .reveal"), (node, seen, eye) => {
	if (!seen) return;
	node.classList.add("in");
	eye.unobserve(node);
}, { threshold: .15 });

const bar = document.querySelector(".bar");
const settle = () => bar.classList.toggle("down", scrollY > innerHeight * .5);
addEventListener("scroll", settle, { passive: true });
settle();

// The torch follows the hand; left alone, it wanders.
const torch = document.querySelector(".torch");
if (torch) {
	const faces = all("li", torch);
	const said = document.querySelector(".lit");
	const world = document.createElement("span");
	const name = document.createTextNode("");
	said.append(name, world);
	let places = [];
	const measure = () => {
		const from = torch.getBoundingClientRect();
		places = faces.map((face) => {
			const box = face.getBoundingClientRect();
			return [box.x - from.x + box.width / 2, box.y - from.y + box.height / 2];
		});
	};
	let closest = -1;
	const light = (x, y) => {
		const reach = Math.max(130, torch.clientWidth * .2);
		let best = Infinity;
		let found = closest;
		places.forEach(([left, top], k) => {
			const far = Math.hypot(left - x, top - y);
			if (far < best) { best = far; found = k; }
			faces[k].style.setProperty("--lit", Math.max(0, 1 - far / reach).toFixed(2));
		});
		if (found !== closest) {
			closest = found;
			name.data = faces[found].querySelector("img").alt;
			world.textContent = faces[found].dataset.world;
		}
	};
	new ResizeObserver(measure).observe(torch);
	measure();
	let held = 0;
	torch.addEventListener("pointermove", (event) => {
		const from = torch.getBoundingClientRect();
		held = performance.now();
		light(event.clientX - from.x, event.clientY - from.y);
	});
	if (calm) {
		light(places[0][0], places[0][1]);
	} else {
		torch.classList.add("dark");
		let timer = 0;
		watch([torch], (node, seen) => {
			clearInterval(timer);
			if (seen) timer = setInterval(() => {
				const now = performance.now();
				if (!moving || now - held < 2500) return;
				light(torch.clientWidth * (.5 + .46 * Math.sin(now / 3100)), torch.clientHeight * (.5 + .44 * Math.sin(now / 2300 + 1)));
			}, 70);
		});
	}
}

// Embers rise where the ground burns.
if (!calm) {
	for (const canvas of all("canvas.embers")) {
		const pen = canvas.getContext("2d");
		let sparks = [];
		let running = false;
		let last = 0;
		const born = (anywhere) => ({ x: Math.random(), y: anywhere ? Math.random() : 1.03, up: .05 + Math.random() * .12, size: .8 + Math.random() * 2.2, sway: Math.random() * 6.3, heat: Math.random() });
		const size = () => {
			const scale = Math.min(devicePixelRatio, 1.5);
			canvas.width = canvas.clientWidth * scale;
			canvas.height = canvas.clientHeight * scale;
			sparks = Array.from({ length: Math.min(70, Math.round(canvas.clientWidth / 18)) }, () => born(true));
		};
		const draw = (now) => {
			if (!running) return;
			requestAnimationFrame(draw);
			const step = Math.min(.05, (now - last) / 1000);
			last = now;
			if (!moving) return;
			pen.clearRect(0, 0, canvas.width, canvas.height);
			pen.globalCompositeOperation = "lighter";
			const scale = canvas.width / canvas.clientWidth;
			sparks.forEach((spark, k) => {
				spark.y -= spark.up * step;
				spark.sway += step * 1.7;
				if (spark.y < -.03) sparks[k] = born(false);
				const fade = Math.min(1, Math.max(0, spark.y * 1.5)) * (.5 + .5 * Math.sin(spark.sway * 2.3 + k));
				pen.fillStyle = `rgb(255 ${Math.round(110 + 110 * spark.heat)} ${Math.round(30 + 90 * spark.heat)} / ${(.25 + .6 * fade).toFixed(2)})`;
				pen.beginPath();
				pen.ellipse((spark.x + Math.sin(spark.sway) * .012) * canvas.width, spark.y * canvas.height, spark.size * scale * .6, spark.size * scale * (1 + spark.up * 6), Math.sin(spark.sway) * .4, 0, 7);
				pen.fill();
			});
		};
		new ResizeObserver(size).observe(canvas);
		watch([canvas], (node, seen) => {
			const before = running;
			running = seen;
			if (seen && !before) { last = performance.now(); requestAnimationFrame(draw); }
		});
	}
}

// On an Android phone the first button takes the file at once, and shows what to do next.
if (/Android/i.test(navigator.userAgent)) {
	for (const link of all("a[data-file]")) {
		link.href = link.dataset.file;
		link.addEventListener("click", () => document.getElementById("install").scrollIntoView());
	}
}
