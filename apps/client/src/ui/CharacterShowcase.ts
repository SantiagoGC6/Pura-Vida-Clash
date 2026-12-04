import { ARSENAL, ROSTER } from "@puravidaclash/config";

/** Lobby character picker and weapon strip. Selection state stays in SettingsPanel: this view
 *  drives its buttons and redraws on the "characterChanged" event. */
export function initCharacterShowcase() {
  const byId = (id: string) => document.getElementById(id)!;
  const sprite = byId("showcase-sprite");
  const dots = byId("showcase-dots");

  for (let i = 0; i < ROSTER.length; i++) {
    dots.appendChild(document.createElement("span"));
  }

  function render(index: number) {
    const c = ROSTER[index];
    if (!c) return;
    sprite.style.backgroundImage = `url(/art/characters/${c.slug}-idle.png)`;
    sprite.setAttribute("aria-label", c.name);
    byId("showcase-name").textContent = c.name;
    byId("showcase-tagline").textContent = c.tagline;
    [...dots.children].forEach((d, i) => d.classList.toggle("on", i === index));
  }

  byId("showcase-prev").addEventListener("click", () => byId("btn-home-prev").click());
  byId("showcase-next").addEventListener("click", () => byId("btn-home-next").click());
  window.addEventListener("characterChanged", (e) => render((e as CustomEvent<number>).detail));
  render(Number(localStorage.getItem("puravidaclash-home-char")) || 0);

  for (const w of ARSENAL) {
    const card = document.createElement("div");
    card.className = "arsenal-card";
    const img = document.createElement("img");
    img.src = `/art/${w.sprite}.png`;
    img.alt = "";
    const name = document.createElement("b");
    name.textContent = w.name;
    const role = document.createElement("span");
    role.textContent = w.role;
    card.append(img, name, role);
    byId("arsenal").appendChild(card);
  }
}
