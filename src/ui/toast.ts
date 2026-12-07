/** Small stacked notices in the top-right corner, visible over the HUD and the menus. */
export class Toasts {
  private root: HTMLElement;
  constructor(parent: HTMLElement) { this.root = document.createElement('div'); this.root.className = 'toasts'; parent.appendChild(this.root); }
  show(title: string, sub: string, kind: 'ach' | 'info' = 'ach') {
    const el = document.createElement('div'); el.className = `toast ${kind}`;
    const b = document.createElement('b'); b.textContent = title; const s = document.createElement('span'); s.textContent = sub; el.append(b, s);
    this.root.appendChild(el); while (this.root.children.length > 4) this.root.firstElementChild!.remove();
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 400); }, 4200);
  }
}
