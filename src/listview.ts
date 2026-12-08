// SPDX-License-Identifier: GPL-3.0-or-later
import { clear, h } from "./dom";

export interface ListViewOptions<T> {
  key: (item: T) => string;
  searchText: (item: T) => string;
  render: (item: T) => Node;
  /** Items that cannot be selected (e.g. whitelisted ones) */
  selectable?: (item: T) => boolean;
  emptyText: string;
}

const PAGE = 200;

/** Simple list with search, bulk selection and paged rendering. */
export class ListView<T> {
  readonly el: HTMLElement;
  private items: T[] = [];
  private selected = new Set<string>();
  private query = "";
  private limit = PAGE;
  private extraFilter: (item: T) => boolean = () => true;
  private listEl: HTMLElement;
  private countEl: HTMLElement;
  onChange: () => void = () => {};

  constructor(private o: ListViewOptions<T>) {
    this.countEl = h("span", { class: "muted" });
    this.listEl = h("div", { class: "list" });
    this.el = h(
      "div",
      { class: "listview" },
      h(
        "div",
        { class: "toolbar" },
        h("input", {
          type: "search",
          placeholder: "Search…",
          oninput: (e: Event) => {
            this.query = (e.target as HTMLInputElement).value.toLowerCase();
            this.limit = PAGE;
            this.render();
          },
        }),
        h("button", { class: "ghost", onclick: () => this.selectVisible(true) }, "Select visible"),
        h("button", { class: "ghost", onclick: () => this.selectVisible(false) }, "Clear selection"),
        this.countEl,
      ),
      this.listEl,
    );
    this.render();
  }

  setItems(items: T[]) {
    this.items = items;
    const keys = new Set(items.map(this.o.key));
    for (const k of this.selected) if (!keys.has(k)) this.selected.delete(k);
    this.limit = PAGE;
    this.render();
  }

  getItems() {
    return this.items;
  }

  setFilter(fn: (item: T) => boolean) {
    this.extraFilter = fn;
    this.limit = PAGE;
    this.render();
  }

  removeKeys(keys: Iterable<string>) {
    const ks = new Set(keys);
    this.items = this.items.filter((i) => !ks.has(this.o.key(i)));
    ks.forEach((k) => this.selected.delete(k));
    this.render();
  }

  selectedItems(): T[] {
    return this.items.filter((i) => this.selected.has(this.o.key(i)));
  }

  private visible(): T[] {
    return this.items.filter(
      (i) => this.extraFilter(i) && (!this.query || this.o.searchText(i).toLowerCase().includes(this.query)),
    );
  }

  private canSelect(i: T) {
    return this.o.selectable ? this.o.selectable(i) : true;
  }

  private selectVisible(on: boolean) {
    for (const i of this.visible()) {
      const k = this.o.key(i);
      if (on && this.canSelect(i)) this.selected.add(k);
      else this.selected.delete(k);
    }
    this.render();
  }

  render() {
    const vis = this.visible();
    this.countEl.textContent = `${vis.length} items · ${this.selected.size} selected`;
    clear(this.listEl);
    if (!vis.length) {
      this.listEl.append(h("div", { class: "empty" }, this.o.emptyText));
    }
    for (const item of vis.slice(0, this.limit)) {
      const k = this.o.key(item);
      const enabled = this.canSelect(item);
      if (!enabled) this.selected.delete(k);
      const cb = h("input", {
        type: "checkbox",
        checked: this.selected.has(k),
        disabled: !enabled,
        onchange: (e: Event) => {
          if ((e.target as HTMLInputElement).checked) this.selected.add(k);
          else this.selected.delete(k);
          this.countEl.textContent = `${vis.length} items · ${this.selected.size} selected`;
          this.onChange();
        },
      });
      this.listEl.append(h("label", { class: "row" + (enabled ? "" : " disabled") }, cb, this.o.render(item)));
    }
    if (vis.length > this.limit) {
      this.listEl.append(
        h(
          "button",
          {
            class: "ghost more",
            onclick: () => {
              this.limit += PAGE;
              this.render();
            },
          },
          `Show more (${vis.length - this.limit} left)`,
        ),
      );
    }
    this.onChange();
  }
}
