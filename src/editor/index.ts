/**
 * Editor entry (lazy chunk). One shell per document hosts the UI for every element on the page:
 * a fixed full-viewport host with a shadow root, Tailwind adopted into it, Preact rendering inside.
 */
import { h, render } from "preact";
import type { Instance } from "../instance";
import { adoptEditorStyles } from "../ui/styles";
import { App } from "./App";
import { EditorController } from "./controller";
import { installDropPaste } from "./dropPaste";
import { EditorStore } from "./store";

interface Shell {
  host: HTMLElement;
  mount: HTMLElement;
  store: EditorStore;
  uninstall: () => void;
}

const shells = new WeakMap<Document, Shell>();

function getShell(doc: Document): Shell {
  const existing = shells.get(doc);
  if (existing) return existing;
  const host = doc.createElement("div");
  host.dataset.s3dEditor = "";
  host.style.cssText = "position:fixed;inset:0;z-index:2147483000;pointer-events:none;";
  const root = host.attachShadow({ mode: "open" });
  adoptEditorStyles(root);
  const mount = doc.createElement("div");
  root.append(mount);
  doc.body.append(host);
  const store = new EditorStore();
  render(h(App, { store }), mount);
  const shell = { host, mount, store, uninstall: installDropPaste(doc, store) };
  shells.set(doc, shell);
  return shell;
}

/**
 * Attaches the editor to an instance. `remove` deletes the element (storage + page); it is called by the
 * layers panel after the user confirmed. Returns a detach function.
 */
export function attachEditor(instance: Instance, remove: () => Promise<void>): () => void {
  const doc = instance.box.host.ownerDocument;
  const shell = getShell(doc);
  const controller = new EditorController(instance, shell.store, remove);
  shell.store.controllers.push(controller);
  shell.store.select(controller.id);
  shell.store.notify();
  return () => {
    controller.dispose();
    const list = shell.store.controllers;
    list.splice(list.indexOf(controller), 1);
    if (shell.store.selectedId === controller.id) shell.store.selectedId = list[0]?.id ?? null;
    if (list.length === 0) {
      shell.uninstall();
      render(null, shell.mount);
      shell.host.remove();
      shells.delete(doc);
    } else shell.store.notify();
  };
}
