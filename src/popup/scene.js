// The aquarium scene with the fish mascot. The mood comes from data-mood on the scene element,
// and data-bait="mail" adds the hook. All parts are static markup from this extension, never email data.
export const floor = '<svg class="floor" viewBox="0 0 336 22" preserveAspectRatio="none" aria-hidden="true"><path fill="currentColor" d="M0 10c30-8 60 6 96 2s62-10 98-4 70 8 100 2 30-4 42-2v14H0Z"/></svg>';
const weed = (cls) => `<svg class="weed ${cls}" width="16" height="40" viewBox="0 0 16 40" aria-hidden="true"><path fill="currentColor" d="M8 40C2 30 12 24 6 14 3 8 8 3 9 0c2 6-2 9 1 15 5 9-4 15 2 25Z"/></svg>`;

// Drawn behind the sand: light rays and a sunken ship
const backdrop = `<svg class="reef" viewBox="0 0 336 118" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
  <path class="ray" d="M70 0h26L60 118H30Z"/><path class="ray" d="M150 0h16l-30 118h-20Z"/><path class="ray" d="M232 0h30l-14 118h-34Z"/>
  <g class="far" fill="currentColor" transform="translate(104 -8) rotate(-9 70 100)">
    <path d="M14 112 22 90h98l-8 22Z"/><path d="M42 90V77h28v13Z"/>
    <path d="M84 90 89 50" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M78 62 98 66" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
    <circle class="hole" cx="36" cy="99" r="2.6"/><circle class="hole" cx="54" cy="99" r="2.6"/><circle class="hole" cx="72" cy="99" r="2.6"/><circle class="hole" cx="90" cy="99" r="2.6"/>
  </g>
</svg>`;
// Drawn in front of the sand: corals, rocks, a starfish and a shell
const reef = `<svg class="reef" viewBox="0 0 336 118" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
  <g class="mid" fill="currentColor"><ellipse cx="118" cy="112" rx="14" ry="6"/><ellipse cx="200" cy="113" rx="9" ry="4"/></g>
  <g class="mid"><path class="fan" d="M268 112v-12m0 0c-14-2-18-22-6-30 10-6 24 0 22 14-1 9-8 15-16 16m0 0-8-26m8 26 2-30m-2 30 12-22m-12 22-14-14"/></g>
  <g class="near">
    <path class="branch" d="M300 112V96m0 6-9-11v-8m9 13 10-12 3-7m-3 7 7 1"/>
    <path fill="currentColor" d="M146 113c0-12 26-12 26 0Z"/><path d="M151 108c3-3 5 2 8-1s5 2 8-1" fill="none" stroke="var(--tone-bg)" stroke-width="1.2" stroke-linecap="round" opacity=".6"/>
    <path fill="currentColor" d="m186 104 2.2 4.6 5 .4-3.8 3.2 1.3 4.9-4.7-2.7-4.7 2.7 1.3-4.9-3.8-3.2 5-.4Z"/>
    <path fill="currentColor" d="M226 114c0-6 4-9 7-9s7 3 7 9Z"/>
  </g>
</svg>`;

export function buildScene(scene, templates = document) {
  scene.setAttribute("aria-hidden", "true");
  scene.innerHTML = backdrop + floor + reef + weed("w1") + weed("w2");
  const bait = scene.dataset.bait;
  if (bait && scene.dataset.mood !== "asleep") scene.append(templates.querySelector(`#hook-${bait}`).content.cloneNode(true));
  scene.append(templates.querySelector("#fish-template").content.cloneNode(true));
  if (scene.dataset.mood === "asleep") for (const b of scene.querySelectorAll(".bubbles i")) b.textContent = "z";
}

