<script module lang="ts">
	/** Cómo está WhatsApp Web, como lo dice el programa (`wa.state`). */
	type Linked = 'loading' | 'qr' | 'ready' | 'away';
	/** Lo último que se supo, mientras Vendebot siga abierto: quien vuelve a la página lo ve así desde el principio, y no «abriendo». */
	let known: Linked = 'loading';
</script>

<script lang="ts">
	import RotateCw from '@lucide/svelte/icons/rotate-cw';
	import Send from '@lucide/svelte/icons/send';
	import X from '@lucide/svelte/icons/x';
	import { relay, type Draft } from './relay.svelte.ts';
	import Page from '../../botzcore-vendebot-navegador-plugin/src/Page.svelte';
	import { browsing } from '../../botzcore-vendebot-navegador-plugin/src/browsing.svelte.ts';

	// WhatsApp Web, a la vista: en un navegador del negocio que corre en un equipo de la persona, y que se maneja desde
	// aquí como el del plugin Navegador (es su pieza). Arriba, cómo está la cuenta: sin vincular, mientras enseña su
	// código; dentro, una vez escaneado. La sesión queda en ese equipo, en la carpeta de este plugin.

	let linked = $state<Linked>(known);
	$effect(() => {
		known = linked;
	});

	// Se le pregunta mientras su página está a la vista: seguido mientras no está dentro, y de tarde en tarde después.
	$effect(() => {
		if (browsing.standing !== 'open') return;
		let on = true;
		void (async () => {
			while (on) {
				const said = (await browsing.tell({ does: 'wa.state' }).catch(() => undefined)) as { state?: Linked } | undefined;
				if (!on) return;
				if (said?.state) linked = said.state;
				await new Promise((done) => setTimeout(done, linked === 'ready' ? 8000 : 2500));
			}
		})();
		return () => (on = false);
	});

	const says: Record<Linked, { label: string; more: string }> = {
		loading: { label: 'Abriendo', more: 'WhatsApp Web se está abriendo en tu equipo.' },
		away: { label: 'Abriendo', more: 'WhatsApp Web se está abriendo en tu equipo.' },
		qr: { label: 'Sin vincular', more: 'En tu teléfono: WhatsApp → Dispositivos vinculados → Vincular un dispositivo, y escanea el código de abajo.' },
		ready: { label: 'Vinculado', more: 'Tu cuenta está dentro. La sesión queda guardada en este equipo.' }
	};
	/** Lo que no deja abrirlo, si algo: sin equipo que conteste, sin navegador en él, o lo que falló, como él lo dice. */
	const stuck = $derived.by(() => {
		if (browsing.standing === 'machineless') return { label: 'Sin equipo', more: 'Ningún equipo tuyo contesta ahora. WhatsApp Web corre en un equipo con el motor de botzcore encendido.' };
		if (browsing.standing === 'browserless') return { label: 'Falta Chrome', more: `Instala Chrome o Edge en ${browsing.machine ?? 'tu equipo'} y WhatsApp Web se abre solo.` };
		if (browsing.standing === 'wrong') return { label: 'No se abrió', more: `${browsing.trouble} Se vuelve a intentar solo.` };
		return undefined;
	});
	const now = $derived(stuck ?? (browsing.standing === 'open' ? says[linked] : says.loading));

	// Lo que su persona retoca de cada respuesta antes de aprobarla, por cuál es.
	let edited = $state<Record<string, string>>({});
	const textOf = (draft: Draft) => edited[draft.id] ?? draft.reply;
	let sending = $state<string>();
	async function approve(draft: Draft) {
		sending = draft.id;
		await relay.approve(draft, textOf(draft));
		sending = undefined;
	}
	// A quién se atiende en modo de prueba: se elige entre los chats que se ven en WhatsApp, por su nombre.
	let adding = $state('');
	$effect(() => {
		if (browsing.standing === 'open' && linked === 'ready' && relay.loaded) void relay.look();
	});
	function add() {
		const name = adding.trim();
		if (!name || relay.settings.only.includes(name)) return;
		adding = '';
		void relay.choose({ only: [...relay.settings.only, name] });
	}
	const offered = $derived(relay.names.filter((name) => !relay.settings.only.includes(name)));

	// Su equipo: a quién le pregunta su bot lo que no sabe. Un grupo, o las personas que elija, por su nombre en WhatsApp.
	let teaming = $state('');
	function team() {
		const name = teaming.trim();
		if (!name || relay.settings.team.includes(name)) return;
		teaming = '';
		// Quien contesta lo que el bot pregunta no es un cliente: sale de los contactos de la prueba, si estaba.
		void relay.choose({ team: [...relay.settings.team, name], only: relay.settings.only.filter((one) => one !== name) });
	}
	const teamable = $derived(relay.names.filter((name) => !relay.settings.team.includes(name)));

	// Una prueba sin WhatsApp: lo que el bot contestaría a un cliente que escribe eso.
	let sample = $state('');
</script>

<div class="whatsapp">
	<div class="strip">
		<span class="state" data-on={browsing.standing === 'open' && linked === 'ready'} data-wait={!stuck && (browsing.standing !== 'open' || linked === 'loading' || linked === 'away')}>
			<span class="dot" aria-hidden="true"></span>{now.label}
		</span>
		<p class="more" role="status">{now.more}</p>
		<button class="icon-btn" type="button" aria-label="Recargar WhatsApp Web" title="Recargar WhatsApp Web" disabled={browsing.standing !== 'open'} onclick={() => browsing.nav('reload')}>
			<RotateCw class="size-4" />
		</button>
	</div>
	<div class="body">
		<aside class="side" aria-label="Quién contesta en WhatsApp">
			{#if relay.loaded}
				<section class="part">
					<label class="row">
						<span class="what"><span class="name">Atender WhatsApp</span><span class="aside">Lo que llegue desde que lo enciendas. Nunca grupos ni chats silenciados.</span></span>
						<input class="toggle" type="checkbox" role="switch" checked={relay.settings.on} disabled={!relay.settings.bot} onchange={(event) => relay.choose({ on: event.currentTarget.checked })} />
					</label>
					<label class="field-row">
						<span class="label">Contesta</span>
						<select class="pick" value={relay.settings.bot} onchange={(event) => relay.choose({ bot: event.currentTarget.value, ...(event.currentTarget.value ? {} : { on: false }) })}>
							<option value="">Elige un bot</option>
							{#each relay.bots as bot (bot.id)}<option value={bot.id}>{bot.name}</option>{/each}
						</select>
					</label>
					<label class="row">
						<span class="what"><span class="name">Modo de prueba</span><span class="aside">{relay.settings.test ? 'Solo se atiende a los contactos que elijas aquí.' : 'Se atiende a cualquiera que escriba.'}</span></span>
						<input class="toggle" type="checkbox" role="switch" checked={relay.settings.test} onchange={(event) => relay.choose({ test: event.currentTarget.checked })} />
					</label>
					{#if relay.settings.test}
						<div class="only">
							{#if relay.settings.only.length}
								<ul class="chosen" aria-label="Contactos de la prueba">
									{#each relay.settings.only as name (name)}
										<li class="who">
											<span class="who-name">{name}</span>
											<button type="button" class="who-out" aria-label="Quitar a {name}" onclick={() => relay.choose({ only: relay.settings.only.filter((one) => one !== name) })}><X class="size-3" /></button>
										</li>
									{/each}
								</ul>
							{/if}
							<form
								class="add"
								onsubmit={(event) => {
									event.preventDefault();
									add();
								}}
							>
								<input class="pick" type="text" list="whatsapp-chats" placeholder="Nombre del chat, como sale en WhatsApp" aria-label="Añadir un contacto a la prueba" bind:value={adding} />
								<datalist id="whatsapp-chats">{#each offered as name (name)}<option value={name}></option>{/each}</datalist>
								<button class="btn" type="submit" disabled={!adding.trim()}>Añadir</button>
							</form>
						</div>
					{/if}
					<label class="row">
						<span class="what"><span class="name">Que conteste solo</span><span class="aside">{relay.settings.auto ? 'Manda lo que el bot conteste, sin esperarte.' : 'Apruebas tú cada respuesta antes de que salga.'}</span></span>
						<input class="toggle" type="checkbox" role="switch" checked={relay.settings.auto} onchange={(event) => relay.choose({ auto: event.currentTarget.checked })} />
					</label>
					<div class="row">
						<span class="what"
							><span class="name">Preguntarle a tu equipo</span><span class="aside"
								>{relay.settings.team.length ? 'Lo que tu bot no sepa se lo pregunta ahí, y lo que le contesten se lo dice al cliente.' : 'Elige un grupo o personas de WhatsApp: lo que tu bot no sepa se lo pregunta a ellos.'}</span
							></span
						>
					</div>
					<div class="only">
						{#if relay.settings.team.length}
							<ul class="chosen" aria-label="A quién le pregunta tu bot">
								{#each relay.settings.team as name (name)}
									<li class="who">
										<span class="who-name">{name}</span>
										<button type="button" class="who-out" aria-label="Dejar de preguntarle a {name}" onclick={() => relay.choose({ team: relay.settings.team.filter((one) => one !== name) })}><X class="size-3" /></button>
									</li>
								{/each}
							</ul>
						{/if}
						<form
							class="add"
							onsubmit={(event) => {
								event.preventDefault();
								team();
							}}
						>
							<input class="pick" type="text" list="whatsapp-team" placeholder="Grupo o persona, como sale en WhatsApp" aria-label="Añadir a quién le pregunta tu bot" bind:value={teaming} />
							<datalist id="whatsapp-team">{#each teamable as name (name)}<option value={name}></option>{/each}</datalist>
							<button class="btn" type="submit" disabled={!teaming.trim()}>Añadir</button>
						</form>
						{#if relay.asks.length}<p class="waiting">{relay.asks.length === 1 ? 'Una pregunta espera respuesta.' : `${relay.asks.length} preguntas esperan respuesta.`}</p>{/if}
					</div>
				</section>

				<section class="part grow">
					<h2 class="label">Por aprobar</h2>
					{#if relay.note}<p class="status" role="status">{relay.note}</p>{/if}
					<ul class="drafts">
						{#each relay.drafts as draft (draft.id)}
							<li class="draft">
								<p class="from">{draft.chat}</p>
								<p class="asked">{draft.asked}</p>
								<textarea class="reply" rows="4" aria-label="Respuesta para {draft.chat}" value={textOf(draft)} oninput={(event) => (edited[draft.id] = event.currentTarget.value)}></textarea>
								<div class="acts">
									<button class="btn btn-ghost" type="button" onclick={() => relay.discard(draft)}><X class="size-4" /> Descartar</button>
									<button class="btn" type="button" disabled={sending === draft.id || !textOf(draft).trim()} onclick={() => approve(draft)}>
										<Send class="size-4" />{draft.chat === 'Prueba' ? 'Vale' : 'Enviar'}
									</button>
								</div>
							</li>
						{:else}
							<li class="none">Aquí aparece lo que tu bot conteste, para que lo mires antes de enviarlo.</li>
						{/each}
					</ul>
				</section>

				<form
					class="try"
					onsubmit={(event) => {
						event.preventDefault();
						const said = sample.trim();
						if (!said) return;
						sample = '';
						void relay.tried(said);
					}}
				>
					<input class="pick" type="text" placeholder="Prueba: escribe como un cliente" aria-label="Probar con un mensaje de ejemplo" bind:value={sample} disabled={!relay.settings.bot || relay.busy} />
					<button class="btn" type="submit" disabled={!relay.settings.bot || relay.busy || !sample.trim()}>Probar</button>
				</form>
			{/if}
		</aside>
		<div class="view"><Page bare /></div>
	</div>
</div>

<style>
	/* Lo que espera respuesta del equipo, dicho bajo su grupo. */
	.waiting {
		margin-top: 0.375rem;
		color: var(--color-muted);
		font-size: 0.75rem;
	}

	.whatsapp {
		container-type: inline-size;
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 24rem;
	}

	/* Cómo está la cuenta, en una línea sobre lo que se ve. */
	.strip {
		display: flex;
		flex: none;
		align-items: center;
		gap: 0.75rem;
		padding: 0.75rem 1rem 0;
	}

	.state {
		display: flex;
		flex: none;
		align-items: center;
		gap: 0.5rem;
		height: 1.75rem;
		padding-inline: 0.75rem;
		border-radius: 999px;
		background: var(--color-warn-soft);
		color: var(--color-ink);
		font-size: 0.929rem;
		font-weight: 500;
		white-space: nowrap;
	}

	.dot {
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 50%;
		background: var(--color-warn);
	}

	.state[data-on='true'] {
		background: var(--color-accent-soft);
	}

	.state[data-on='true'] .dot {
		background: var(--color-accent);
	}

	.state[data-wait='true'] {
		background: color-mix(in oklab, var(--color-ink) 6%, transparent);
		color: var(--color-muted);
	}

	.state[data-wait='true'] .dot {
		background: var(--color-muted);
		animation: wait 1.2s ease-in-out infinite;
	}

	@keyframes wait {
		50% {
			opacity: 0.3;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.state[data-wait='true'] .dot {
			animation: none;
		}
	}

	.more {
		flex: 1;
		min-width: 0;
		color: var(--color-muted);
		font-size: 0.929rem;
	}

	.body {
		display: flex;
		flex: 1;
		min-height: 0;
	}

	.view {
		flex: 1;
		min-width: 0;
		min-height: 0;
	}

	/* Quién contesta y lo que espera su visto bueno, al lado de lo que se ve. */
	.side {
		display: flex;
		flex: none;
		flex-direction: column;
		gap: 1rem;
		width: 21rem;
		min-height: 0;
		padding: 0.75rem 0 1rem 1rem;
	}

	.part {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.part.grow {
		flex: 1;
		min-height: 0;
	}

	.row,
	.field-row {
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}

	.row {
		cursor: pointer;
	}

	.what {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
	}

	.name {
		font-weight: 500;
	}

	.aside,
	.status,
	.none,
	.asked {
		color: var(--color-muted);
		font-size: 0.857rem;
	}

	.label {
		flex: none;
		color: var(--color-muted);
		font-size: 0.857rem;
		font-weight: 500;
	}

	.pick {
		flex: 1;
		min-width: 0;
		height: 2rem;
		padding-inline: 0.625rem;
		border-radius: var(--round-md);
		background: color-mix(in oklab, var(--color-ink) 5%, transparent);
		color: inherit;
		font: inherit;
	}

	.pick:focus-visible,
	.reply:focus-visible {
		outline: 2px solid var(--color-ink);
		outline-offset: 1px;
	}

	/* Los contactos de la prueba: cada uno con cómo quitarlo, y debajo cómo añadir otro. */
	.only {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.chosen {
		display: flex;
		flex-wrap: wrap;
		gap: 0.375rem;
	}

	.who {
		display: flex;
		align-items: center;
		gap: 0.25rem;
		max-width: 100%;
		height: 1.75rem;
		padding-inline: 0.625rem 0.25rem;
		border-radius: 999px;
		background: color-mix(in oklab, var(--color-ink) 8%, transparent);
		font-size: 0.929rem;
	}

	.who-name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.who-out {
		display: grid;
		flex: none;
		place-items: center;
		width: 1.25rem;
		height: 1.25rem;
		border-radius: 50%;
		color: var(--color-muted);
		cursor: pointer;
	}

	.who-out:hover {
		background: color-mix(in oklab, var(--color-ink) 12%, transparent);
		color: var(--color-ink);
	}

	.who-out:focus-visible {
		outline: 2px solid var(--color-ink);
		outline-offset: 1px;
	}

	.add {
		display: flex;
		gap: 0.5rem;
	}

	.drafts {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 0.75rem;
		min-height: 0;
		overflow-y: auto;
	}

	.draft {
		display: flex;
		flex-direction: column;
		gap: 0.375rem;
		padding: 0.75rem;
		border-radius: var(--round-md);
		box-shadow: inset 0 0 0 1px var(--color-line);
	}

	.from {
		overflow: hidden;
		font-weight: 500;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.asked {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		white-space: pre-line;
	}

	.reply {
		width: 100%;
		padding: 0.5rem 0.625rem;
		border-radius: var(--round-md);
		background: color-mix(in oklab, var(--color-ink) 5%, transparent);
		color: inherit;
		font: inherit;
		resize: vertical;
	}

	.acts {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
	}

	.try {
		display: flex;
		flex: none;
		gap: 0.5rem;
	}

	/* Estrecha, lo que se ve va debajo de lo demás. */
	@container (max-width: 52rem) {
		.body {
			flex-direction: column;
		}

		.side {
			width: auto;
			max-height: 50%;
			padding-right: 1rem;
		}
	}
</style>
