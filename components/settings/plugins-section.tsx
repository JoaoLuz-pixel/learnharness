"use client";

import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { ChevronRight, ExternalLink, FolderOpen, RefreshCw, Shield, Trash2, Upload } from "lucide-react";
import { usePlugins } from "@/components/plugins";
import { PluginIdentityIcon } from "@/components/plugin-icon";
import type { FrontendPlugin } from "@/components/plugin-manager";
import { HostDialog } from "@/components/host-dialog";
import { Button } from "@/components/ui/button";
import { SettingsRow, SettingsSection } from "./controls";
import { PluginEnableControls } from "./plugin-enable-controls";
import { CatalogOperationStatus, CommunityPluginBrowser } from "./community-plugin-browser";
import { communitySource, pluginVersionLabel } from "@/src/core";

export const PLUGIN_TRUST_WARNING = "Community plugins run unreviewed third-party code. They are not sandboxed and can read or change local files, including your chats and credentials, and make network requests.";

/** What the server says a zip holds (app/api/plugin-install). */
export interface PluginZipSummary {
	id: string; name: string; version: string; minAppVersion: string;
	author?: string; description?: string; repository?: string; frontend: boolean; backend: boolean;
}
/** What uninstalling removes (app/api/plugin-uninstall GET). */
export interface PluginFolderView { id: string; kind: "package" | "development"; link: boolean; remote?: string; path: string }

export interface PluginUpdateView { id: string; current: string; repository: string; latest?: string; available: boolean; error?: string }

async function postZip(file: File, mode: "inspect" | "install"): Promise<PluginZipSummary> {
	const res = await fetch(`/api/plugin-install?mode=${mode}`, { method: "POST", headers: { "Content-Type": "application/zip" }, body: file });
	const body = await res.json().catch(() => ({ error: `Request failed (${res.status})` })) as { plugin?: PluginZipSummary; error?: string };
	if (!res.ok || !body.plugin) throw new Error(body.error ?? `Request failed (${res.status})`);
	return body.plugin;
}
const isZip = (file: File) => file.name.toLowerCase().endsWith(".zip");

/**
 * Settings → Core plugins / Community plugins: the original project's layout
 * (Restricted mode, catalog, Installed plugins). The fork adds (owner,
 * 2026-12-07) "Install from file" beside Browse, and update notices and a
 * full uninstall on plugins that weren't installed from the catalog; catalog
 * plugins update and uninstall through the catalog.
 */
export function PluginsSection({ onOpenSettings, origin = "community" }: { onOpenSettings?: (pluginId: string) => void; origin?: "core" | "community" }) {
	const { manager, snapshot } = usePlugins();
	const core = origin === "core";
	const allowed = snapshot.communityEnabled === true;
	const modeBusy = snapshot.loading || snapshot.communityChanging || (!allowed && (snapshot.refreshing || snapshot.plugins.some(plugin => plugin.busy)));
	const plugins = snapshot.plugins.filter(plugin => plugin.info.origin === origin);
	const [updates, setUpdates] = useState<Record<string, PluginUpdateView>>({});
	const [notice, setNotice] = useState("");
	const checkUpdates = useCallback(async () => {
		try {
			const res = await fetch("/api/plugin-updates", { cache: "no-store" });
			if (!res.ok) return;
			const { updates: list } = await res.json() as { updates: PluginUpdateView[] };
			setUpdates(Object.fromEntries(list.map(u => [u.id, u])));
		} catch { /* offline: no update notices */ }
	}, []);
	const fileInstalled = (plugin: FrontendPlugin) => plugin.info.origin === "community" && !plugin.info.repository;
	const communityIds = core || !allowed ? "" : plugins.filter(fileInstalled).map(p => `${p.info.id}@${p.info.manifest?.version ?? ""}`).join(",");
	useEffect(() => { if (communityIds) void checkUpdates(); }, [communityIds, checkUpdates]);
	const installed = snapshot.loading ? <p role="status" className="text-xs text-muted-foreground">Loading plugins…</p>
		: plugins.length === 0 ? <p className="text-xs text-muted-foreground">{core ? "No Core plugins available." : "No community plugins installed."}</p>
			: plugins.map(plugin => <PluginRow key={plugin.info.id} plugin={plugin} onSettings={() => onOpenSettings?.(plugin.info.id)}
				fileInstalled={allowed && fileInstalled(plugin)} update={updates[plugin.info.id]} onChanged={text => { setNotice(text); void checkUpdates(); }} />);
	return <SettingsSection title={core ? "Core plugins" : "Community plugins"} testid={core ? "section-core-plugins" : "section-plugins"}>
		{snapshot.error && snapshot.error !== snapshot.communityModeError && <p role="alert" className="text-xs text-destructive">{snapshot.error}</p>}
		{core ? installed : <div className="flex flex-col gap-3 [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-border/60 [&>*:not(:last-child)]:pb-4">
			<div>
				<div className={allowed ? undefined : "rounded-lg border border-border bg-muted/25 p-4"}>
					<PluginSettingsAction
						label={<span className="flex items-center gap-2">{!allowed && <Shield aria-hidden="true" className="size-4 text-muted-foreground" />}Restricted mode</span>}
						hint={allowed ? "Turn off community plugins without changing your saved choices." : "Community plugins are off."}>
						<Button variant={allowed ? "outline" : "default"} type="button" disabled={!manager || modeBusy} onClick={() => void manager?.setCommunityEnabled(!allowed)}>
							{allowed ? "Turn on restricted mode" : "Exit restricted mode"}
						</Button>
					</PluginSettingsAction>
					{!allowed && <div className="mt-3 space-y-1 border-t border-border/60 pt-3 font-prose text-sm leading-relaxed text-muted-foreground">
						<p>{PLUGIN_TRUST_WARNING}</p>
						<p>Exiting restricted mode resumes any plugins you previously enabled.</p>
					</div>}
				</div>
				{snapshot.communityModeError && <div role="alert" className="mt-2 space-y-2 text-xs text-destructive"><p>{snapshot.communityModeError}</p><Button variant="outline" size="sm" disabled={!manager || snapshot.communityChanging} onClick={() => void manager?.setCommunityEnabled(false)}>Retry saving Restricted mode</Button></div>}
				{(!allowed || snapshot.communityChanging) && snapshot.catalogOperation?.phase !== "success" && <CatalogOperationStatus operation={snapshot.catalogOperation} />}
			</div>
			{allowed && !snapshot.communityChanging && <div className="space-y-3">
				<BrowseControl onOpenSettings={onOpenSettings} />
				<InstallBar onInstalled={setNotice} />
				{notice && <p role="status" data-testid="plugin-notice" className="font-prose text-sm text-foreground">{notice}</p>}
			</div>}
			<div className="space-y-3" data-testid="plugin-authoring-help">
				<h3 className="text-xs uppercase tracking-widest text-muted-foreground">Build a plugin</h3>
				<PluginSettingsAction label="Authoring skill" hint="Download the authoring skill for your coding agent.">
					<Button variant="outline" size="sm" asChild><a href="/plugin-authoring/learnharness-plugins.zip" download={`learnharness-plugins-${process.env.LH_VERSION ?? "authoring"}.zip`} data-testid="download-plugin-authoring">Download authoring skill</a></Button>
				</PluginSettingsAction>
				{allowed && <details data-testid="plugin-install-help" className="group font-prose text-sm text-muted-foreground">
					<summary className="flex w-fit cursor-pointer list-none items-center gap-1 hover:text-foreground [&::-webkit-details-marker]:hidden"><ChevronRight aria-hidden="true" className="size-3 transition-transform group-open:rotate-90" /> Manual installation</summary>
					<ol className="mt-2 list-decimal space-y-2 pl-5">
						<li>Use the folder button next to Installed plugins on desktop, or find <code>plugins/</code> inside your LearnHarness data folder.</li>
						<li>Copy or clone the plugin into a folder named for its plugin ID. A prebuilt plugin contains <code>dist/manifest.json</code>; follow the project’s build instructions if it doesn’t.</li>
						<li>Refresh Installed plugins, then enable the plugin if you trust it.</li>
						<li>Restart LearnHarness after changing loaded code. Preserve the plugin’s <code>data/</code> when updating.</li>
					</ol>
				</details>}
			</div>
			{allowed && !snapshot.communityChanging && <InstalledCommunityPlugins>{installed}</InstalledCommunityPlugins>}
		</div>}
	</SettingsSection>;
}

function PluginSettingsAction({ label, hint, children }: { label: React.ReactNode; hint: string; children: React.ReactNode }) {
	return <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
		<div className="min-w-0 font-prose">
			<div className="text-base font-semibold">{label}</div>
			<p className="text-sm text-muted-foreground">{hint}</p>
		</div>
		{children}
	</div>;
}

function InstalledCommunityPlugins({ children }: { children: React.ReactNode }) {
	const { manager, snapshot } = usePlugins();
	const openFolder = window.lh?.openPluginsFolder;
	const [folderError, setFolderError] = useState(false);
	return <div className="space-y-3" data-testid="group-installed-plugins">
		<div className="flex items-center justify-between gap-2">
			<h3 className="text-xs uppercase tracking-widest text-muted-foreground">Installed plugins</h3>
			<div className="flex items-center gap-1">
				<Button variant="ghost" size="icon-sm" aria-label="Refresh plugins" title="Refresh plugins" aria-busy={snapshot.refreshing}
					disabled={!manager || snapshot.refreshing || snapshot.plugins.some(plugin => plugin.busy)} onClick={() => void manager?.refresh()}>
					<RefreshCw aria-hidden="true" className={snapshot.refreshing ? "animate-spin" : undefined} />
				</Button>
				{openFolder && <Button variant="ghost" size="icon-sm" aria-label="Open plugins folder" title="Open plugins folder" onClick={() => {
					setFolderError(false);
					void openFolder().catch(() => setFolderError(true));
				}}><FolderOpen aria-hidden="true" /></Button>}
			</div>
		</div>
		{folderError && <p role="alert" className="font-prose text-sm text-destructive">Could not open the plugins folder.</p>}
		{snapshot.conflicts.map(conflict => <p role="alert" key={conflict.id} className="break-words font-prose text-sm text-destructive">{conflict.error}</p>)}
		{children}
	</div>;
}

// Off removes this subtree, including the open intent, even when the change
// originated in another window. Operation status lives in the window manager.
function BrowseControl({ onOpenSettings }: { onOpenSettings?: (pluginId: string) => void }) {
	const { manager, snapshot } = usePlugins();
	const [open, setOpen] = useState(false);
	return <div className="space-y-3">
		<PluginSettingsAction label="Community catalog" hint="Find and install plugins made by the community.">
			<Button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>Browse</Button>
		</PluginSettingsAction>
		{open ? <CommunityPluginBrowser onClose={() => setOpen(false)} operation={snapshot.catalogOperation} onInstall={offer => void manager?.installFromCatalog(offer)} onUninstall={plugin => void manager?.uninstallFromCatalog(plugin.info)} onOpenSettings={id => { setOpen(false); onOpenSettings?.(id); }} />
			: <CatalogOperationStatus operation={snapshot.catalogOperation} />}
	</div>;
}

function PluginRow({ plugin, onSettings, fileInstalled = false, update, onChanged }: {
	plugin: FrontendPlugin; onSettings: () => void;
	/** A community plugin not installed from the catalog (fork): GitHub updates and full uninstall. */
	fileInstalled?: boolean; update?: PluginUpdateView; onChanged?: (text: string) => void;
}) {
	const { info } = plugin;
	const { manager, snapshot } = usePlugins();
	const [updating, setUpdating] = useState(false);
	const [updateError, setUpdateError] = useState("");
	const [uninstalling, setUninstalling] = useState(false);
	const runUpdate = async () => {
		if (!update?.latest || !window.confirm(`Update ${name} from v${update.current} to v${update.latest}? Its saved data is kept.`)) return;
		setUpdating(true); setUpdateError("");
		try {
			const res = await fetch("/api/plugin-updates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: info.id }) });
			const body = await res.json().catch(() => ({})) as { error?: string; to?: string; restartRequired?: boolean };
			if (!res.ok) throw new Error(body.error ?? `Update failed (${res.status})`);
			await manager?.refresh();
			onChanged?.(`${name} updated to v${body.to}.${body.restartRequired ? " Restart LearnHarness to use the new version." : ""}`);
		} catch (err) { setUpdateError((err as Error).message); }
		finally { setUpdating(false); }
	};
	const name = info.manifest?.name ?? info.id;
	const nameWithIcon = <span className="inline-flex min-w-0 items-center gap-2"><PluginIdentityIcon info={info} className="size-4 shrink-0 text-muted-foreground" /><span className="min-w-0 break-words">{name}</span></span>;
	const community = info.origin === "community";
	const status = plugin.busy ? "Saving…" : plugin.phase === "loading" ? "Loading…" : undefined;
	const controls = <div className="flex shrink-0 items-center gap-2">
		{community && info.repository && <Button asChild variant="ghost" size="icon-sm">
			<a href={communitySource(info.repository)} target="_blank" rel="noreferrer" aria-label={`Catalog source for ${name}: ${info.repository}`} title={info.repository}><ExternalLink aria-hidden="true" /></a>
		</Button>}
		{community && info.repository && <Button variant="outline" size="sm" aria-label={`Uninstall ${name}`} title={info.enabled ? "Disable the plugin before uninstalling" : "Uninstall the build and keep its saved data"} disabled={!manager || !snapshot.catalogUninstallableIds?.includes(info.id) || snapshot.catalogOperation?.phase === "pending" || plugin.busy} onClick={() => void manager?.uninstallFromCatalog(info)}>Uninstall</Button>}
		<PluginEnableControls plugin={plugin} onSettings={onSettings} settingsWhenDisabled />
		{fileInstalled && <Button variant="ghost" size="icon-sm" aria-label={`Uninstall ${name}`} title={`Uninstall ${name}`} data-testid="plugin-uninstall"
			disabled={!manager || plugin.busy || snapshot.refreshing} onClick={() => setUninstalling(true)}><Trash2 aria-hidden="true" /></Button>}
	</div>;
	const description = info.manifest?.description;
	return <div className="border-t border-border/60 pt-3" data-testid={`plugin-${info.id}`}>
		{community ? <div className="flex items-start justify-between gap-4">
			<div className="min-w-0 font-prose">
				<div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 break-words" data-testid="community-plugin-metadata">
					<span className="min-w-0 text-base font-semibold">{nameWithIcon}</span>
					<span className="text-sm text-muted-foreground">{pluginVersionLabel(info.manifest?.version)}</span>
					{info.manifest?.author && <span className="text-sm text-muted-foreground">{info.manifest.author}</span>}
				</div>
				{description && <p className="mt-0.5 break-words text-sm text-muted-foreground">{description}</p>}
				{status && <p role="status" className="text-sm text-muted-foreground">{status}</p>}
			</div>
			{controls}
		</div> : <>
			<SettingsRow label={nameWithIcon} hint={plugin.busy ? "Saving…" : plugin.error ? "Error" : status ?? (info.enabled ? "Enabled" : "Disabled")}>{controls}</SettingsRow>
			{description && <p className="mt-1 font-prose text-sm text-muted-foreground">{description}</p>}
		</>}
		{fileInstalled && update?.available && <div data-testid="plugin-update" className="mt-2 flex flex-wrap items-center gap-2 text-xs">
			<span className="text-foreground">Update available: v{update.latest}</span>
			<Button type="button" variant="outline" size="xs" disabled={updating || snapshot.refreshing} onClick={() => void runUpdate()}>{updating ? "Updating…" : "Update"}</Button>
		</div>}
		{fileInstalled && update?.error && !update.available && <p className="mt-1 text-[11px] text-muted-foreground">Update check: {update.error}</p>}
		{updateError && <p role="alert" className="mt-1 break-words text-xs text-destructive">{updateError}</p>}
		{plugin.error && <p role="alert" className="mt-2 break-words text-xs text-destructive">{plugin.error}</p>}
		{uninstalling && <UninstallDialog id={info.id} name={name} version={info.manifest?.version} enabled={info.enabled} backend={!!info.manifest?.backend}
			onClose={() => setUninstalling(false)} onDone={text => { setUninstalling(false); onChanged?.(text); }} />}
	</div>;
}

/** The install entry point: a file picker button, and dropping a .zip on it. */
function InstallBar({ onInstalled }: { onInstalled: (text: string) => void }) {
	const { manager } = usePlugins();
	const input = useRef<HTMLInputElement>(null);
	const [file, setFile] = useState<File | null>(null);
	const [summary, setSummary] = useState<PluginZipSummary | null>(null);
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const [over, setOver] = useState(false);

	const choose = async (picked: File | undefined) => {
		setError(""); onInstalled("");
		if (!picked) return;
		if (!isZip(picked)) { setError("Choose a .zip file containing a built plugin."); return; }
		setBusy(true);
		try { setSummary(await postZip(picked, "inspect")); setFile(picked); }
		catch (err) { setError((err as Error).message); }
		finally { setBusy(false); if (input.current) input.current.value = ""; }
	};
	const install = async (enable: boolean) => {
		if (!file || !summary) return;
		await postZip(file, "install");
		setSummary(null); setFile(null);
		await manager?.refresh();
		if (enable) await manager?.setEnabled(summary.id, true);
		onInstalled(`${summary.name} v${summary.version} installed${enable ? " and enabled" : ". Switch it on below when you're ready"}.`);
	};
	const drop = (event: DragEvent<HTMLDivElement>) => {
		if (!event.dataTransfer?.types.includes("Files")) return;
		event.preventDefault(); event.stopPropagation(); setOver(false);
		void choose(event.dataTransfer.files[0]);
	};

	return <div data-testid="plugin-install" onDragOver={e => { if (e.dataTransfer?.types.includes("Files")) { e.preventDefault(); e.stopPropagation(); setOver(true); } }}
		onDragLeave={() => setOver(false)} onDrop={drop}
		className={`-m-2 space-y-2 rounded-md border border-dashed p-2 transition-colors ${over ? "border-primary bg-primary/5" : "border-transparent"}`}>
		<PluginSettingsAction label="Install from file" hint="Install a ready-built plugin .zip. Nothing runs until you enable it.">
			<Button type="button" variant="outline" data-testid="plugin-install-button" disabled={busy || !manager} onClick={() => input.current?.click()}>
				<Upload aria-hidden="true" />{busy ? "Checking…" : "Install plugin from file…"}
			</Button>
		</PluginSettingsAction>
		<p className="font-prose text-sm text-muted-foreground">Or drop a plugin <code>.zip</code> here.</p>
		<input ref={input} type="file" accept=".zip,application/zip" hidden aria-hidden="true" tabIndex={-1} onChange={e => void choose(e.currentTarget.files?.[0])} />
		{error && <p role="alert" data-testid="plugin-install-error" className="break-words text-xs text-destructive">{error}</p>}
		{summary && <InstallDialog summary={summary} onCancel={() => { setSummary(null); setFile(null); }} onInstall={install} />}
	</div>;
}

export function InstallDialogBody({ summary, onCancel, onInstall }: { summary: PluginZipSummary; onCancel: () => void; onInstall: (enable: boolean) => Promise<void> }) {
	const [enable, setEnable] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const go = async () => {
		setBusy(true); setError("");
		try { await onInstall(enable); } catch (err) { setError((err as Error).message); setBusy(false); }
	};
	return <div data-testid="plugin-install-dialog">
		<h2 className="text-sm font-semibold text-card-foreground">Install {summary.name}?</h2>
		<dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
			<dt className="text-muted-foreground">Version</dt><dd data-testid="install-version">{summary.version}</dd>
			{summary.author && <><dt className="text-muted-foreground">Author</dt><dd>{summary.author}</dd></>}
			<dt className="text-muted-foreground">Plugin id</dt><dd><code>{summary.id}</code></dd>
			<dt className="text-muted-foreground">Runs</dt><dd>{[summary.frontend && "in the app window", summary.backend && "on the app's server (files and network)"].filter(Boolean).join(" and ")}</dd>
			{summary.repository && <><dt className="text-muted-foreground">Updates</dt><dd>from github.com/{summary.repository}</dd></>}
		</dl>
		{summary.description && <p className="mt-3 font-prose text-sm text-muted-foreground">{summary.description}</p>}
		<p className="mt-3 text-xs text-muted-foreground">{PLUGIN_TRUST_WARNING}</p>
		<label className="mt-3 flex items-center gap-2 text-xs text-foreground">
			<input type="checkbox" data-testid="install-enable" checked={enable} onChange={e => setEnable(e.currentTarget.checked)} /> Enable after installing
		</label>
		{error && <p role="alert" className="mt-2 break-words text-xs text-destructive">{error}</p>}
		<div className="mt-4 flex justify-end gap-2">
			<Button type="button" variant="outline" size="sm" onClick={onCancel} disabled={busy}>Cancel</Button>
			<Button type="button" size="sm" data-testid="install-confirm" onClick={() => void go()} disabled={busy}>{busy ? "Installing…" : "Install"}</Button>
		</div>
	</div>;
}

function InstallDialog(props: { summary: PluginZipSummary; onCancel: () => void; onInstall: (enable: boolean) => Promise<void> }) {
	const frame = <div className="mx-4 w-full max-w-md rounded-xl border bg-card p-5 shadow-lg" onClick={e => e.stopPropagation()} />;
	return <HostDialog open frame={frame} aria-label={`Install ${props.summary.name}`} onClose={() => { props.onCancel(); return "closed"; }}
		backdropProps={{ className: "fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm" }}><InstallDialogBody {...props} /></HostDialog>;
}

/** The uninstall confirmation: always deletes code AND data (owner's choice);
 *  a development folder (git clone / source) gets its own explanation. */
export function UninstallDialogBody({ name, version, folder, busy, error, onCancel, onConfirm, startsBriefly = false }: {
	name: string; version?: string; folder: PluginFolderView | null; busy: boolean; error: string; onCancel: () => void; onConfirm: () => void;
	/** Switched off but has a server part: it runs briefly for its uninstall trigger. */
	startsBriefly?: boolean;
}) {
	return <div data-testid="plugin-uninstall-dialog">
		<h2 className="text-sm font-semibold text-card-foreground">Uninstall {name}{version ? ` v${version}` : ""}?</h2>
		{!folder ? <p className="mt-2 text-xs text-muted-foreground">{error ? "" : "Checking its folder…"}</p>
			: folder.kind === "development" ? <div className="mt-2 space-y-2 text-xs text-muted-foreground">
				<p>This plugin is a <strong className="text-foreground">local copy of a git repository</strong> (a development folder). Its folder, including the source code and git history, is deleted from this computer. The repository online is not touched, so you can clone it again later.</p>
				{folder.remote && <p>Repository: <code className="break-all text-foreground">{folder.remote}</code></p>}
				<p>Changes in this folder that were never pushed are lost. Its saved data is deleted too.</p>
			</div>
			: <p className="mt-2 text-xs text-muted-foreground">{folder.link ? "This plugin's folder is a link: the link is removed, the folder it points to is kept. " : ""}Its code and all the data it saved are deleted. Installing it again later starts fresh.</p>}
		{folder && startsBriefly && <p data-testid="uninstall-starts-briefly" className="mt-2 text-xs text-muted-foreground">{name} will run briefly to clean up before it&apos;s removed.</p>}
		{error && <p role="alert" className="mt-2 break-words text-xs text-destructive">{error}</p>}
		<div className="mt-4 flex justify-end gap-2">
			<Button type="button" variant="outline" size="sm" onClick={onCancel} disabled={busy}>Cancel</Button>
			<Button type="button" variant="destructive" size="sm" data-testid="uninstall-confirm" onClick={onConfirm} disabled={busy || !folder}>{busy ? "Uninstalling…" : "Uninstall"}</Button>
		</div>
	</div>;
}

function UninstallDialog({ id, name, version, enabled, backend, onClose, onDone }: { id: string; name: string; version?: string; enabled: boolean; backend: boolean; onClose: () => void; onDone: (text: string) => void }) {
	const { manager } = usePlugins();
	const [folder, setFolder] = useState<PluginFolderView | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	useEffect(() => {
		let live = true;
		fetch(`/api/plugin-uninstall?id=${encodeURIComponent(id)}`, { cache: "no-store" })
			.then(async res => { const body = await res.json() as PluginFolderView & { error?: string }; if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`); if (live) setFolder(body); })
			.catch(err => { if (live) setError((err as Error).message); });
		return () => { live = false; };
	}, [id]);
	const confirm = async () => {
		setBusy(true); setError("");
		try {
			// The server sends the plugin its uninstall trigger FIRST (it may stop
			// the uninstall), then switches it off and deletes it.
			const res = await fetch("/api/plugin-uninstall", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
			const body = await res.json().catch(() => ({})) as { error?: string; restartRequired?: boolean; notes?: string[] };
			if (!res.ok) throw new Error(body.error ?? `Uninstall failed (${res.status})`);
			await manager?.refresh();
			onDone([`${name} was uninstalled.`, ...(body.notes ?? []), body.restartRequired ? "Restart LearnHarness to finish removing it." : ""].filter(Boolean).join(" "));
		} catch (err) { setError((err as Error).message); setBusy(false); }
	};
	const frame = <div className="mx-4 w-full max-w-md rounded-xl border bg-card p-5 shadow-lg" onClick={e => e.stopPropagation()} />;
	return <HostDialog open frame={frame} aria-label={`Uninstall ${name}`} onClose={() => { if (!busy) onClose(); return "closed"; }}
		backdropProps={{ className: "fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm" }}>
		<UninstallDialogBody name={name} version={version} folder={folder} busy={busy} error={error} onCancel={onClose} onConfirm={() => void confirm()} startsBriefly={!enabled && backend} />
	</HostDialog>;
}
