// Lo que un bot contesta a un cliente, como sale por WhatsApp. El bot lo escribe de una vez, y ahí dentro van varias
// cosas distintas (Vendebot le dice cómo, en su guía de venta): mensajes aparte, separados por una línea «---»; fotos,
// cada una en su línea como una imagen de Markdown (por su dirección en la web, o «foto» por la que su catálogo tiene
// en este equipo con el nombre del producto); y líneas para su persona, que empiezan por «@equipo:» y al cliente
// no le llegan. Aquí se parte en lo que se manda, en su orden.

/** Algo que se manda: un mensaje de texto, una foto por su dirección, o la foto de un producto, que está en el equipo, por su nombre. */
export type Part = { text: string } | { image: string; alt: string } | { photo: string };

/** Los mensajes que se mandan de una vez, como mucho: lo que pase de ahí es un bot que se ha ido de largo. */
const most = 8;

/**
 * Lo que un bot marca con su formato, como se escribe en WhatsApp: la negrita con un asterisco y no con dos, los
 * títulos como negrita, y un enlace con su nombre delante.
 */
export const plain = (said: string) =>
	said
		.replace(/[*]{2}([^*]+)[*]{2}/g, '*$1*')
		.replace(/^#{1,6} +(.+)$/gm, '*$1*')
		.replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '$1: $2')
		.replace(/\n{3,}/g, '\n\n')
		.trim();

const photo = /^!\[([^\]\n]*)\]\((https:\/\/[^)\s]+)\)$/;
/** La foto de un producto por su nombre: `![nombre del producto](foto)`. */
const kept = /^!\[([^\]\n]+)\]\(foto\)$/i;
const note = /^@equipo:\s*(.*)$/i;
const rule = /^\s*-{3,}\s*$/;

/** Lo que se manda de una respuesta, en su orden, y lo que es solo para su persona. */
export function parted(reply: string): { parts: Part[]; notes: string[] } {
	const parts: Part[] = [];
	const notes: string[] = [];
	let lines: string[] = [];
	const closed = () => {
		const text = plain(lines.join('\n'));
		if (text) parts.push({ text });
		lines = [];
	};
	for (const line of reply.replace(/\r/g, '').split('\n')) {
		const told = note.exec(line.trim());
		if (told) {
			if (told[1].trim()) notes.push(told[1].trim());
			continue;
		}
		if (rule.test(line)) {
			closed();
			continue;
		}
		const shot = photo.exec(line.trim());
		if (shot) {
			closed();
			parts.push({ image: shot[2], alt: shot[1].trim() });
			continue;
		}
		const own = kept.exec(line.trim());
		if (own) {
			closed();
			parts.push({ photo: own[1].trim() });
			continue;
		}
		lines.push(line);
	}
	closed();
	return { parts: parts.slice(0, most), notes };
}

/** Un dato de lo que un bot le deja dicho a su equipo: con su nombre («Cliente», «Total»), o suelto. */
export type Row = { label?: string; text: string };

/**
 * Lo que un bot le deja dicho a su equipo en una línea, partido para leerlo: de qué va, y cada dato en su línea. El bot
 * lo escribe en campos separados por « | » («Pedido nuevo | Producto: … | Total: …»), como Vendebot le pide; lo que
 * venga de corrido se parte por sus frases.
 */
export function noted(note: string): { title: string; rows: Row[] } {
	const piped = note
		.split(/\s+\|\s+/)
		.map((one) => one.trim())
		.filter(Boolean);
	const chunks =
		piped.length > 1
			? piped
			: note
					.split(/(?<=[.!?])\s+(?=[A-ZÁÉÍÓÚÑ¿¡])/)
					.map((one) => one.trim().replace(/\.$/, ''))
					.filter(Boolean);
	const row = (chunk: string): Row => {
		const named = /^([^:¿?]{2,28}):\s+([\s\S]+)$/.exec(chunk);
		return named ? { label: named[1].trim(), text: named[2].trim() } : { text: chunk };
	};
	const [first, ...rest] = chunks.map(row);
	if (!first) return { title: '', rows: [] };
	// «Pedido nuevo: tal cosa» dice de qué va y un dato a la vez.
	return first.label ? { title: first.label, rows: [{ text: first.text }, ...rest] } : { title: first.text, rows: rest };
}

/**
 * Lo mismo, como se le manda a su equipo por WhatsApp: qué es (un pedido, una pregunta, un aviso), de qué chat, y cada
 * dato en su línea. `asks`: si espera que le contesten, que entonces lo dice al final.
 */
export function shaped(note: string, chat: string, asks: boolean): string {
	const { title, rows } = noted(note);
	const order = /^pedido/i.test(title);
	const head = order ? `🧾 *${title}*` : asks ? '❓ *Pregunta de un cliente*' : '📌 *Aviso de tu bot*';
	const data = rows.map((one) => (one.label ? `• *${one.label}:* ${one.text}` : `• ${one.text}`));
	const foot = asks ? [order ? '_Responde aquí lo que falta y se lo digo al cliente._' : '_Responde aquí y se lo digo al cliente._'] : [];
	return [[head, `Chat: ${chat}`], order ? [] : [title], data, foot]
		.filter((block) => block.length)
		.map((block) => block.join('\n'))
		.join('\n\n');
}
