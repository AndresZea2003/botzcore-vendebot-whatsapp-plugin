import { siWhatsapp } from 'simple-icons';
import { mount, unmount } from 'svelte';
import styles from './whatsapp.css?inline';
import { browsing } from '../../botzcore-vendebot-navegador-plugin/src/browsing.svelte.ts';
import { relay } from './relay.svelte.ts';
import Whatsapp from './Whatsapp.svelte';
import type { PluginKit, PluginParts } from './kit.ts';
import { outside, pointed } from './outside.ts';

// Lo que el plugin WhatsApp le da a Vendebot: su página, con WhatsApp Web a la vista en un navegador propio del
// negocio, que corre en un equipo de la persona. El navegador (lo que se ve, cómo se maneja, su programa en la máquina)
// es el del plugin Navegador, de su carpeta de al lado: aquí solo se le dice que abra WhatsApp Web y se cuenta cómo está
// la cuenta. Cada plugin tiene su programa arrancado aparte, con su carpeta: las sesiones de este no son las de aquel.

/** Cada `rem` de la hoja, en el tamaño base de Vendebot (--vb-rem, 14px), y no en el de la página (16px). */
const measured = (css: string) =>
	css.replace(/(@(?:media|container)[^{]*)|(-?(?:\d+\.?\d*|\.\d+))rem\b/g, (_, condition: string | undefined, size: string) => condition ?? `calc(${size} * var(--vb-rem, 14px))`);

let sheet: CSSStyleSheet | undefined;
function sheeted(): CSSStyleSheet {
	if (sheet) return sheet;
	const css = measured(styles);
	// Las propiedades registradas (@property) no valen dentro de una sombra: se registran en la página, una vez.
	const registered = css.match(/@property\s+[^{]+\{[^}]*\}/g) ?? [];
	if (registered.length && !document.getElementById('vendebot-whatsapp-properties')) {
		const style = document.createElement('style');
		style.id = 'vendebot-whatsapp-properties';
		style.textContent = registered.join('\n');
		document.head.append(style);
	}
	sheet = new CSSStyleSheet();
	sheet.replaceSync(css);
	return sheet;
}

const parts: PluginParts = {
	// El canal del que trae conversaciones, como Vendebot enseña cada una: su nombre, y su marca en su color.
	channel: {
		label: 'WhatsApp Web',
		icon: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="#${siWhatsapp.hex}"><path d="${siWhatsapp.path}"/></svg>`,
		// Lo que su persona escribe en una de esas conversaciones de Vendebot, o aprueba allí, sale por WhatsApp.
		send: (kit, name, text) => relay.deliver(kit, name, text),
		dismiss: (_kit, name) => relay.dropped(name)
	},
	// Mientras Vendebot está abierto, en la página que sea: lo que llega por WhatsApp se le dice al bot elegido.
	watch: (kit) => relay.attend(kit),
	page(into: HTMLElement, kit: PluginKit) {
		if (outside(kit)) return pointed(into, kit);
		const host = document.createElement('div');
		host.style.height = '100%';
		const root = host.attachShadow({ mode: 'open' });
		root.adoptedStyleSheets = [sheeted()];
		const target = document.createElement('div');
		target.className = 'navegador';
		target.style.height = '100%';
		root.append(target);
		into.append(host);
		// Mientras su página está a la vista, el navegador se mira; al irse, se deja de mirar. Sigue abierto en su máquina.
		const leave = browsing.watch(kit);
		relay.ensure(kit);
		const app = mount(Whatsapp, { target });
		return () => {
			leave();
			void unmount(app);
			host.remove();
		};
	}
};

export default parts;
