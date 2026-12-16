import { isBusiness, machineOf, reached, within } from '../../botzcore-vendebot-navegador-plugin/src/browsing.svelte.ts';
import type { Bot, PluginKit } from './kit.ts';
import { parted, shaped } from './parts.ts';

// El puente entre WhatsApp y las conversaciones de Vendebot. Mientras Vendebot está abierto (la parte `watch` del
// plugin), mira cada poco qué chats tienen mensajes nuevos, le dice al bot elegido lo que escribió el cliente, en una
// conversación de Vendebot con el nombre de ese chat, y deja lo que el bot contesta por aprobar; o lo manda, si su
// persona eligió que conteste solo. Lo que lee y escribe en WhatsApp Web lo hace el programa (`wa.*`).
//
// Solo atiende lo que llega desde que se enciende: lo que ya estaba sin leer se deja como estaba. Nunca grupos ni
// chats silenciados. Abrir un chat para leerlo lo da por leído ante quien escribió.

/**
 * Lo que su persona eligió: si atiende, qué bot, y si contesta solo. Y a quién: en modo de prueba (`test`), solo a los
 * chats que eligió (`only`, por su nombre en WhatsApp), que es como viene, para probarlo sin que le conteste a nadie más.
 */
export type Settings = { on: boolean; bot: string; auto: boolean; test: boolean; only: string[]; team: string[] };
/**
 * Algo que el bot no supo y se le preguntó a su equipo (`team`: un grupo, o las personas elegidas, por su nombre en
 * WhatsApp): de qué chat es, qué se preguntó, y a quién (`sent`): en cada chat, cuál es el mensaje que lo pregunta
 * (`after`: lo que se escriba ahí después es la respuesta) y hasta dónde se leyó ya como respuesta de otra (`seen`).
 */
export type Asked = { id: string; chat: string; text: string; at: number; sent: { to: string; after?: string; seen?: string }[] };
/** Una respuesta que espera a que su persona la apruebe. */
export type Draft = { id: string; chat: string; asked: string; reply: string; at: number; bot?: string; session?: string };
/** Un chat de la lista, como lo da el programa. */
type Listed = { name: string; unread: number; muted: boolean; time: string };
type Message = { id: string; out: boolean; text: string; at: string; kind?: 'text' | 'audio' | 'photo' | 'other'; quoted?: string };
/**
 * Si lo que un bot le deja dicho a su equipo es algo que pregunta, y no un aviso (un pedido cerrado, un reclamo): lleva
 * un signo de pregunta, o pide que le confirmen o le digan algo.
 */
const wonders = (note: string) => note.includes('?') || /\b(confirm\w*|pregunt\w*|consult\w*|ind[ií]qu\w*|inf[oó]rm\w*|saber|necesito)\b/i.test(note);

/** Cuánto espera una pregunta al equipo a que alguien la conteste: pasado eso, se deja. */
const patience = 24 * 60 * 60 * 1000;

/**
 * Lo que un cliente mandó, como se le dice al bot: lo que escribió; y de lo que no es texto (que desde aquí no se oye ni
 * se ve), que lo mandó, entre corchetes, para que el bot lo sepa y le pida que se lo escriba.
 */
function told(one: Message): string {
	const unseen = one.kind === 'audio' ? '[Mandó un audio, que desde aquí no se puede escuchar]' : one.kind === 'photo' ? '[Mandó una foto o un video, que desde aquí no se puede ver]' : one.kind === 'other' ? '[Mandó algo que no es texto, y desde aquí no se puede ver]' : '';
	return [unseen, one.text].filter(Boolean).join(' ');
}
/**
 * Lo que se sabe de cada chat: cómo estaba cuando se miró, y el último mensaje suyo que ya se atendió. Y lo que se le
 * debe (`owed`): cuántos mensajes tenía sin leer cuando se fue a abrir y no se pudo leer, y cuántas veces se intentó
 * (`tries`). Ir a abrirlo ya lo deja como leído en WhatsApp, y sin esto lo que el cliente escribió se perdía.
 */
type Seen = Record<string, { unread: number; time: string; last?: string; owed?: number; tries?: number }>;
/** Cuántas veces se vuelve a intentar leer un chat que no se pudo abrir, antes de dejarlo. */
const stubborn = 5;

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const words = (wrong: unknown) => (wrong instanceof Error ? wrong.message : 'WhatsApp no contestó.');

class Relay {
	settings = $state<Settings>({ on: false, bot: '', auto: false, test: true, only: [], team: [] });
	/** Lo que se le preguntó al grupo del equipo y aún no contestó nadie. */
	asks = $state<Asked[]>([]);
	/** Los chats que se ven ahora en la lista de WhatsApp, por su nombre: entre los que se eligen los de la prueba. */
	names = $state<string[]>([]);
	drafts = $state<Draft[]>([]);
	bots = $state<Bot[]>([]);
	/** Qué está haciendo, o qué no pudo, en palabras para su persona. */
	note = $state('');
	/** Si ya se leyó lo guardado: antes, no se enseña ni se cambia nada. */
	loaded = $state(false);
	/** Mientras le pregunta algo al bot. */
	busy = $state(false);

	#kit: PluginKit | undefined;
	#seen: Seen | undefined;
	/** El chat que quedó abierto: lo que llegue ahí no sale como «sin leer», y se mira aparte. */
	#open: string | undefined;
	#profile: string | undefined;
	#turn = 0;
	/** Lo que ya se le dijo al equipo, de qué chat: para no decírselo dos veces mientras Vendebot sigue abierto. */
	readonly #told = new Set<string>();
	/** Cuándo se miró por última vez si el equipo contestó. */
	#listened = 0;

	/** Empieza a atender, con lo que Vendebot da al plugin: lo que da de vuelta lo para. */
	attend(kit: PluginKit): () => void {
		const turn = ++this.#turn;
		this.#kit = kit;
		const unheard = kit.vendebot.bots.watch((bots) => (this.bots = bots));
		void this.#attending(kit, turn);
		return () => {
			if (this.#turn === turn) this.#turn++;
			unheard();
		};
	}

	/** Lo mismo, donde aún no se atendía: en un Vendebot que no tiene nada corriendo mientras está abierto. */
	ensure(kit: PluginKit) {
		if (!this.#kit) this.attend(kit);
	}

	async #load(kit: PluginKit) {
		const [settings, drafts, seen, asks] = await Promise.all([kit.kept.get('ajustes'), kit.kept.get('pendientes'), kit.kept.get('vistos'), kit.kept.get('preguntas')]);
		const read = <T>(text: string | undefined, otherwise: T): T => {
			try {
				return text ? (JSON.parse(text) as T) : otherwise;
			} catch {
				return otherwise;
			}
		};
		this.settings = { ...this.settings, ...read<Partial<Settings>>(settings, {}) };
		// Antes era un solo grupo, por su nombre.
		const team = this.settings.team as unknown;
		this.settings.team = Array.isArray(team) ? team.filter((one): one is string => typeof one === 'string') : typeof team === 'string' && team ? [team] : [];
		this.drafts = read<Draft[]>(drafts, []);
		this.asks = read<Asked[]>(asks, []).filter((one) => Array.isArray(one.sent));
		this.#seen = read<Seen | undefined>(seen, undefined);
		this.loaded = true;
	}

	/** Si un chat es de los que se atienden: cualquiera, o en modo de prueba solo los elegidos. Nunca el grupo del equipo, que no es un cliente. */
	attends(name: string): boolean {
		return !this.settings.team.includes(name) && (!this.settings.test || this.settings.only.includes(name));
	}

	/** Mira qué chats hay en la lista, para elegir entre ellos, donde WhatsApp ya está dentro. */
	async look() {
		const kit = this.#kit;
		if (!kit) return;
		const said = (await this.#tell(kit, { does: 'wa.chats' }).catch(() => undefined)) as { chats?: Listed[] } | undefined;
		if (said?.chats) this.names = said.chats.map((chat) => chat.name);
	}

	/** Cambia lo elegido, y lo guarda. Al encenderlo, lo que hay sin leer ahora se deja como está. */
	async choose(change: Partial<Settings>) {
		const kit = this.#kit;
		if (!kit) return;
		const was = this.settings.on;
		this.settings = { ...this.settings, ...change };
		if (this.settings.on && !was) this.#seen = undefined;
		await kit.kept.put('ajustes', JSON.stringify(this.settings)).catch((wrong) => (this.note = words(wrong)));
	}

	async #keep(kit: PluginKit) {
		// Lo último de cada chat, y no más de los que caben en lo que un plugin guarda.
		const seen = Object.fromEntries(Object.entries(this.#seen ?? {}).slice(-150));
		await Promise.all([kit.kept.put('vistos', JSON.stringify(seen)), kit.kept.put('pendientes', JSON.stringify(this.drafts.slice(-30))), kit.kept.put('preguntas', JSON.stringify(this.asks.slice(-20)))]).catch(() => undefined);
	}

	async #tell(kit: PluginKit, said: object): Promise<any> {
		const machine = machineOf(kit);
		if (!machine) throw new Error('Ninguno de tus equipos contesta ahora.');
		if (!this.#profile) {
			const kept = await kit.kept.get('perfil');
			if (!isBusiness(kept)) throw new Error('Abre primero la página de WhatsApp y vincula tu cuenta.');
			this.#profile = kept;
		}
		// El motor le da tres minutos a cada cosa y contesta él si no se pudo: esto es solo para la línea que se cae a
		// media pregunta y no contesta nunca, que dejaba de atender hasta recargar la página. Más que el motor, a propósito:
		// lo que él aún puede estar mandando no se da por perdido antes.
		const answered = ((await within(reached(kit, machine.id, { ...said, profile: this.#profile }), 200_000)) ?? {}) as { wrong?: string };
		if (answered.wrong) throw new Error(answered.wrong);
		return answered;
	}

	async #attending(kit: PluginKit, turn: number) {
		const mine = () => turn === this.#turn;
		await this.#load(kit).catch(() => (this.loaded = true));
		while (mine()) {
			let wait = 6000;
			try {
				if (!this.settings.on || !this.settings.bot || document.hidden) wait = 3000;
				else if (!this.bots.some((bot) => bot.id === this.settings.bot)) this.note = 'El bot elegido ya no está: elige otro.';
				else await this.#round(kit, mine);
			} catch (wrong) {
				if (!mine()) return;
				this.note = words(wrong);
				wait = 10_000;
			}
			await sleep(wait);
		}
	}

	/** Una vuelta: mira la lista, y atiende cada chat con algo nuevo. */
	async #round(kit: PluginKit, mine: () => boolean) {
		const { state } = (await this.#tell(kit, { does: 'wa.state' })) as { state: string };
		if (state !== 'ready') {
			this.note = state === 'qr' ? 'WhatsApp no está vinculado: escanea su código.' : 'WhatsApp se está abriendo.';
			return;
		}
		const { chats } = (await this.#tell(kit, { does: 'wa.chats' })) as { chats: Listed[] };
		this.names = chats.map((chat) => chat.name);
		// La primera vez tras encenderlo: lo que hay es de antes, y no se atiende.
		if (!this.#seen) {
			this.#seen = Object.fromEntries(chats.map((chat) => [chat.name, { unread: chat.unread, time: chat.time }]));
			await this.#keep(kit);
			this.note = 'Atendiendo lo que llegue desde ahora.';
			return;
		}
		const fresh = chats.filter((chat) => {
			const was = this.#seen![chat.name];
			return this.attends(chat.name) && chat.unread > 0 && !chat.muted && (!was || was.unread !== chat.unread || was.time !== chat.time);
		});
		// El que quedó abierto no avisa con «sin leer»: se mira también, que abierto ya está.
		// Ni el que se fue a abrir y no se pudo leer: ya no sale como «sin leer», y se le debe; al final, para que no pare a los demás.
		const owed = chats.filter((chat) => this.#seen![chat.name]?.owed && this.attends(chat.name) && !chat.muted && chat.name !== this.#open && !fresh.some((one) => one.name === chat.name)).map((chat) => chat.name);
		const queue = [...fresh.map((chat) => chat.name), ...(this.#open && this.attends(this.#open) && !fresh.some((chat) => chat.name === this.#open) ? [this.#open] : []), ...owed];
		for (const name of queue) {
			if (!mine() || !this.settings.on) return;
			const listed = chats.find((chat) => chat.name === name);
			await this.#serve(kit, name, listed);
		}
		for (const chat of chats) this.#seen[chat.name] = { ...this.#seen[chat.name], unread: queue.includes(chat.name) ? 0 : chat.unread, time: chat.time };
		// Lo que el equipo haya contestado en su grupo a lo que el bot no supo.
		if (mine() && this.settings.on) await this.#heard(kit);
		await this.#keep(kit);
		this.note = this.drafts.length ? '' : this.settings.test && !this.settings.only.length ? 'En modo de prueba y sin contactos elegidos: no se atiende a nadie.' : 'Al día.';
	}

	/** Atiende un chat: lo que el cliente escribió desde la última vez, dicho al bot, y lo que el bot contesta. */
	async #serve(kit: PluginKit, name: string, listed?: Listed) {
		const was = this.#seen![name] ?? { unread: 0, time: '' };
		// Cuántos tenía sin leer: lo que dice la lista, o lo que se le debe de una vez que no se pudo leer.
		const unread = listed?.unread || was.owed || 0;
		type Read = { chat: { name: string; group: boolean; messages: Message[]; photo?: string } };
		let read: Read;
		try {
			read = (await this.#tell(kit, { does: 'wa.read', chat: name, most: 15 })) as Read;
		} catch (wrong) {
			// Ir a abrirlo pudo dejarlo como leído: se le debe, para la vuelta siguiente; y se deja, si no hay manera.
			const tries = (was.tries ?? 0) + 1;
			this.#seen![name] = tries < stubborn && unread ? { ...was, owed: unread, tries } : { unread: 0, time: listed?.time ?? was.time, last: was.last };
			await this.#keep(kit);
			throw wrong;
		}
		const { chat } = read;
		this.#open = name;
		const last = chat.messages.findIndex((one) => one.id === was.last);
		// Desde el último que se atendió; o, si no se sabe cuál fue, los que la lista decía sin leer.
		const since = last >= 0 ? chat.messages.slice(last + 1) : chat.messages.slice(-unread || chat.messages.length);
		// Lo que su persona contestó ella misma después cierra lo anterior: solo cuenta lo que vino tras lo último suyo.
		const after = since.slice(since.findLastIndex((one) => one.out) + 1);
		const asked = after.filter((one) => !one.out).map(told).filter(Boolean);
		this.#seen![name] = { unread: 0, time: listed?.time ?? was.time, last: chat.messages.at(-1)?.id ?? was.last };
		if (chat.group || (last < 0 && !unread) || !asked.length) return;
		await this.#answer(kit, name, asked.join('\n'), chat.photo);
	}

	/**
	 * Le dice algo al bot en la conversación de un chat, y hace con lo que contesta lo que su persona eligió: mandarlo, o
	 * dejarlo por aprobar. Lo que el bot no sepa y pregunte a su equipo sale a su grupo, si eligió uno.
	 */
	async #answer(kit: PluginKit, name: string, said: string, photo?: string) {
		this.note = `Preguntándole a tu bot por ${name}…`;
		this.busy = true;
		try {
			const { session, reply } = await this.ask(kit, name, said);
			// Su foto, para que su persona lo reconozca en Vendebot.
			if (photo) kit.vendebot.talks.about?.(this.settings.bot, session, { photo });
			if (this.settings.auto) {
				// Lo que es solo un aviso para su persona no manda nada, y queda a la vista en la conversación.
				if (await this.#send(kit, name, reply)) kit.vendebot.talks.sent(this.settings.bot, session);
				// Lo que se mandó es ahora lo último de ese chat.
				if (this.#seen?.[name]) this.#seen[name].last = undefined;
			} else this.drafts = [...this.drafts.filter((one) => one.chat !== name), { id: crypto.randomUUID(), chat: name, bot: this.settings.bot, session, asked: said, reply, at: Date.now() }];
			await this.#consult(kit, name, reply).catch((wrong) => (this.note = `No se pudo preguntar a tu equipo: ${words(wrong)}`));
		} finally {
			this.busy = false;
		}
	}

	/**
	 * Lo que el bot le deja dicho a su equipo, dicho a su equipo: cada línea «@equipo:» de su respuesta (una pregunta de
	 * algo que no supo, un pedido, un aviso), como un mensaje en cada chat elegido (un grupo, o cada persona), con cada
	 * dato en su línea y de qué cliente es (`shaped`, en parts.ts). La que pregunta algo queda esperando a que alguien
	 * conteste en alguno (`#heard`).
	 */
	async #consult(kit: PluginKit, name: string, reply: string) {
		const team = this.settings.team;
		const notes = parted(reply).notes;
		if (!team.length || !notes.length) return;
		for (const text of notes.slice(0, 3)) {
			// Lo mismo, ya dicho de ese cliente, no se repite.
			const told = `${name} · ${text}`;
			if (this.#told.has(told) || this.asks.some((one) => one.chat === name && one.text === text)) continue;
			this.#told.add(told);
			// Si espera que le contesten (una pregunta, o un pedido al que le falta algo), o solo avisa.
			const asks = wonders(text);
			const sent: Asked['sent'] = [];
			for (const [at, to] of team.entries()) {
				if (at) await sleep(700);
				try {
					await this.#tell(kit, { does: 'wa.send', chat: to, text: shaped(text, name, asks) });
					if (!asks) continue;
					// El mensaje que la pregunta: lo que venga después de él es la respuesta.
					const { chat } = (await this.#tell(kit, { does: 'wa.read', chat: to, most: 3 })) as { chat: { messages: Message[] } };
					sent.push({ to, after: chat.messages.at(-1)?.id });
				} catch (wrong) {
					this.note = `No se le pudo avisar a ${to}: ${words(wrong)}`;
				}
			}
			if (sent.length) this.asks = [...this.asks, { id: crypto.randomUUID(), chat: name, text, at: Date.now(), sent }];
		}
		// Quedó abierto un chat del equipo, que no es de los que se atienden.
		this.#open = undefined;
		await this.#keep(kit);
	}

	/**
	 * Mira si su equipo contestó algo de lo que se preguntó: lo escrito después de la pregunta, en el grupo o por la
	 * persona a quien se le hizo, se le dice al bot en la conversación del cliente que la hizo, y lo que el bot contesta
	 * le llega al cliente como cualquier otra respuesta. Vale la del primero que conteste. Una respuesta que cita la
	 * pregunta es de esa; si no, de la más antigua que espera ahí.
	 */
	async #heard(kit: PluginKit) {
		const fresh = this.asks.filter((one) => Date.now() - one.at < patience);
		if (fresh.length !== this.asks.length) this.asks = fresh;
		// No en cada vuelta: abrir sus chats una y otra vez le quita la vista a los de los clientes.
		if (!this.asks.length || Date.now() - this.#listened < 10_000) return;
		this.#listened = Date.now();
		const given = new Map<string, string[]>();
		const read = new Map<string, string>();
		for (const to of new Set(this.asks.flatMap((one) => one.sent.map((sent) => sent.to)))) {
			const said = (await this.#tell(kit, { does: 'wa.read', chat: to, most: 40 }).catch(() => undefined)) as { chat: { group: boolean; messages: Message[] } } | undefined;
			if (!said) continue;
			const { group, messages } = said.chat;
			this.#open = undefined;
			const at = (id?: string) => (id ? messages.findIndex((message) => message.id === id) : -1);
			// Las que se preguntaron ahí y nadie contestó aún, ni ahí ni en otro chat.
			const there = this.asks.filter((one) => !given.has(one.id)).flatMap((one) => one.sent.filter((sent) => sent.to === to).map((sent) => ({ one, sent })));
			const ours = new Set(there.map(({ sent }) => sent.after));
			// Desde dónde cuenta lo escrito para cada pregunta: tras ella, y tras lo que ya se leyó para otra.
			const since = (sent: Asked['sent'][number]) => (at(sent.after) < 0 ? Infinity : Math.max(at(sent.after), at(sent.seen)));
			for (const [where, message] of messages.entries()) {
				// Ni las preguntas mismas, ni lo que no es texto; y con una persona, solo lo que escribe ella (en un grupo
				// también vale lo que su persona conteste desde su teléfono).
				if (ours.has(message.id) || message.kind === 'audio' || !message.text.trim() || (!group && message.out)) continue;
				const open = there.filter(({ one, sent }) => !given.has(one.id) && since(sent) < where);
				// Una respuesta que cita la pregunta es de esa; si no, de la más antigua que espera.
				const whose = (message.quoted && open.find(({ one }) => message.quoted!.includes(one.text.slice(0, 60)))) || open[0];
				if (whose) given.set(whose.one.id, [...(given.get(whose.one.id) ?? []), message.text.trim()]);
			}
			const last = messages.at(-1)?.id;
			if (last) read.set(to, last);
		}
		if (!given.size) return;
		const answered = this.asks.filter((one) => given.has(one.id)).map((one) => ({ ...one }));
		// Lo que queda sin contestar espera desde lo último que se leyó en cada chat: eso ya fue la respuesta de otra.
		this.asks = this.asks.filter((one) => !given.has(one.id)).map((one) => ({ ...one, sent: one.sent.map((sent) => ({ ...sent, seen: read.get(sent.to) ?? sent.seen })) }));
		await this.#keep(kit);
		for (const asked of answered) {
			await this.#answer(kit, asked.chat, `[Tu equipo responde a lo que le preguntaste («${asked.text}»): «${given.get(asked.id)!.join(' ')}». Con eso, contéstale ahora al cliente lo que quedó pendiente.]`);
		}
	}

	/**
	 * Le dice al bot lo que escribió un cliente, en la conversación de ese chat, y da lo que contesta, como se escribe en
	 * WhatsApp. Vendebot la guarda con el nombre del plugin delante («WhatsApp · Ana»), la enseña por su canal, y es
	 * quien le dice al bot que eso es de un cliente y no de su persona.
	 */
	async ask(kit: PluginKit, chat: string, said: string): Promise<{ session: string; reply: string }> {
		const session = await kit.vendebot.talks.begin(this.settings.bot, chat);
		return { session, reply: (await kit.vendebot.talks.say(this.settings.bot, session, said)).trim() };
	}

	/** Una prueba, sin WhatsApp de por medio: lo que el bot contestaría a eso, como respuesta por aprobar de un chat que no existe. */
	async tried(said: string) {
		const kit = this.#kit;
		if (!kit || !this.settings.bot || this.busy) return;
		this.busy = true;
		this.note = 'Preguntándole a tu bot…';
		try {
			const { session, reply } = await this.ask(kit, 'Prueba', said);
			this.drafts = [...this.drafts, { id: crypto.randomUUID(), chat: 'Prueba', bot: this.settings.bot, session, asked: said, reply, at: Date.now() }];
			this.note = '';
		} catch (wrong) {
			this.note = words(wrong);
		} finally {
			this.busy = false;
		}
	}

	/**
	 * Manda algo a un chat, como se escribe en WhatsApp: lo que su persona escribe en esa conversación de Vendebot, o una
	 * respuesta del bot que aprobó allí (la parte `channel` del plugin). Lo que había por aprobar de ese chat ya no espera.
	 */
	async deliver(kit: PluginKit, name: string, text: string): Promise<void> {
		if (!(await this.#send(kit, name, text))) throw new Error('Ahí no hay nada que mandarle al cliente: es solo un aviso para ti.');
		this.#open = name;
		if (this.#seen?.[name]) this.#seen[name].last = undefined;
		this.dropped(name);
	}

	/**
	 * Manda a un chat lo que una respuesta lleva para el cliente, en su orden: cada mensaje, y cada foto (parts.ts). Dice
	 * cuántas cosas mandó: ninguna, donde la respuesta era solo un aviso para su persona. Una foto que no se pudo mandar
	 * no para lo demás: queda dicho.
	 */
	async #send(kit: PluginKit, name: string, reply: string): Promise<number> {
		const { parts } = parted(reply);
		let sent = 0;
		for (const part of parts) {
			if (sent) await sleep(700);
			if ('text' in part) await this.#tell(kit, { does: 'wa.send', chat: name, text: part.text });
			else {
				try {
					await this.#tell(kit, 'photo' in part ? { does: 'wa.send', chat: name, photo: part.photo } : { does: 'wa.send', chat: name, image: part.image });
				} catch (wrong) {
					this.note = `Una foto no se pudo mandar a ${name}: ${words(wrong)}`;
					continue;
				}
			}
			sent++;
		}
		return sent;
	}

	/** Lo que había por aprobar de un chat ya no espera: se mandó desde Vendebot, o su persona no lo quiso. */
	dropped(name: string) {
		if (!this.drafts.some((one) => one.chat === name)) return;
		this.drafts = this.drafts.filter((one) => one.chat !== name);
		if (this.#kit) void this.#keep(this.#kit);
	}

	/** Manda una respuesta aprobada, como quedó escrita, y la quita de las pendientes. La de prueba no va a ningún sitio. */
	async approve(draft: Draft, text: string) {
		const kit = this.#kit;
		if (!kit) return;
		try {
			if (draft.chat !== 'Prueba') {
				if (!(await this.#send(kit, draft.chat, text))) throw new Error('Ahí no hay nada que mandarle al cliente: es solo un aviso para ti.');
				this.#open = draft.chat;
				if (this.#seen?.[draft.chat]) this.#seen[draft.chat].last = undefined;
				// Para Vendebot, esa respuesta ya salió: como era, o como su persona la dejó.
				if (draft.session) kit.vendebot.talks.sent(draft.bot ?? this.settings.bot, draft.session, text.trim() === draft.reply ? undefined : text.trim());
			}
			await this.discard(draft);
		} catch (wrong) {
			this.note = words(wrong);
		}
	}

	async discard(draft: Draft) {
		this.drafts = this.drafts.filter((one) => one.id !== draft.id);
		if (this.#kit) await this.#keep(this.#kit);
	}
}

export const relay = new Relay();
