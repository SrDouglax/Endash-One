import { Plug, PlugZap, Search, Unplug } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import type { McpCandidate, McpImportSource, McpServer, McpTransport } from "../../../data/ServicesSource";
import type { AgentId } from "../../../data/types";
import { useI18n, useRuntime, useWorkspace } from "../../../runtime/context";
import { Button } from "../../common/Button";
import { Segmented } from "../../common/Segmented";
import { splitArguments } from "./arguments";
import { AgentSelect, Empty, Group, Row, Rows, Section, ServiceStatus, useServiceData } from "./kit";

const NAME = /^[a-z][a-z0-9-]{0,39}$/;
const IMPORT_SOURCES: readonly McpImportSource[] = ["claude", "codex"];

function describeTransport(transport: McpTransport): string {
  return transport.kind === "stdio" ? [transport.command, ...transport.args].join(" ") : transport.url;
}

export function McpSection() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const agents = useWorkspace((state) => state.agents);
  const mainAgentId = useWorkspace((state) => state.mainAgentId);
  const servers = useServiceData(["mcp"], (source) => source.listMcp());
  const [agentId, setAgentId] = useState<AgentId | null>(mainAgentId);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<McpTransport["kind"]>("stdio");
  const [command, setCommand] = useState("");
  const [args, setArgs] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const validName = NAME.test(name);
  const parsed = splitArguments(args);
  const ready = validName && Boolean(agentId ?? mainAgentId) && (kind === "stdio" ? command.trim() && parsed.complete : url.trim());

  const connect = async (event: FormEvent) => {
    event.preventDefault();
    const target = agentId ?? mainAgentId;
    if (!ready || !target) return;
    const transport: McpTransport =
      kind === "stdio" ? { kind, command: command.trim(), args: parsed.args } : { kind, url: url.trim() };
    setBusy(true);
    const ok = await runtime.services.attempt((source) => source.connectMcp(target, name, transport), t("services.mcp.connected", { name }));
    setBusy(false);
    if (ok) {
      setName("");
      setCommand("");
      setArgs("");
      setUrl("");
    }
  };

  return (
    <Section id="ed-mcp-title" title={t("services.mcp.title")} detail={t("services.mcp.detail")}>
      <ServiceStatus service={servers} />
      {servers.data && servers.data.length === 0 ? <Empty>{t("services.mcp.none")}</Empty> : null}
      <Rows>
        {(servers.data ?? []).map((server) => (
          <Row
            key={`${server.agentId}:${server.name}`}
            title={server.name}
            meta={[agents[server.agentId]?.name ?? server.agentId, t("services.mcp.tools", { count: server.tools.length })].join(" · ")}
            body={server.tools.length > 0 ? <p className="ed-row__text ed-row__text--clamp">{server.tools.join(", ")}</p> : null}
            actions={
              <Button
                size="sm"
                tone="ghost"
                icon={Unplug}
                onClick={() => void runtime.services.attempt((source) => source.disconnectMcp(server.agentId, server.name), t("services.mcp.disconnected", { name: server.name }))}
              >
                {t("services.mcp.disconnect")}
              </Button>
            }
          />
        ))}
      </Rows>
      <McpImport connected={servers.data ?? []} onChanged={servers.reload} />
      <Group title={t("services.mcp.add")}>
        <form className="ed-form" onSubmit={connect}>
          <div className="ed-form__row">
            <AgentSelect value={agentId ?? mainAgentId} label={t("services.mcp.agent")} onChange={setAgentId} />
            <label className="ed-field ed-field--grow">
              <span className="ed-field__label">{t("services.mcp.name")}</span>
              <input
                className="ed-input ed-input--mono"
                value={name}
                placeholder="docs"
                aria-invalid={name.length > 0 && !validName}
                onChange={(event) => setName(event.target.value.toLowerCase())}
              />
              {name.length > 0 && !validName ? <span className="ed-field__error">{t("services.mcp.nameRule")}</span> : null}
            </label>
          </div>
          <Segmented
            label={t("services.mcp.transport")}
            value={kind}
            options={[
              { value: "stdio", label: t("services.mcp.stdio") },
              { value: "http", label: t("services.mcp.http") },
            ]}
            onChange={(value) => setKind(value)}
          />
          {kind === "stdio" ? (
            <div className="ed-form__row">
              <label className="ed-field ed-field--grow">
                <span className="ed-field__label">{t("services.mcp.command")}</span>
                <input className="ed-input ed-input--mono" value={command} placeholder="npx" onChange={(event) => setCommand(event.target.value)} />
              </label>
              <label className="ed-field ed-field--grow">
                <span className="ed-field__label">{t("services.mcp.args")}</span>
                <input
                  className="ed-input ed-input--mono"
                  value={args}
                  placeholder={'-y @scope/server "/path with spaces"'}
                  aria-invalid={!parsed.complete}
                  aria-describedby="ed-mcp-args"
                  onChange={(event) => setArgs(event.target.value)}
                />
              </label>
            </div>
          ) : null}
          {kind === "stdio" ? (
            <div id="ed-mcp-args" className="ed-field__hint">
              {!parsed.complete ? (
                <span className="ed-field__error">{t("services.mcp.argsOpenQuote")}</span>
              ) : command.trim() ? (
                <>
                  <span>{t("services.mcp.argsExact")}</span>
                  <ol className="ed-facts">
                    {[command.trim(), ...parsed.args].map((value, index) => (
                      <li key={index} className="ed-facts__item">
                        <code className="ed-code">{value === "" ? '""' : value}</code>
                      </li>
                    ))}
                  </ol>
                </>
              ) : null}
            </div>
          ) : (
            <label className="ed-field">
              <span className="ed-field__label">{t("services.mcp.url")}</span>
              <input className="ed-input ed-input--mono" type="url" value={url} placeholder="https://" onChange={(event) => setUrl(event.target.value)} />
            </label>
          )}
          <div className="ed-form__actions">
            <Button type="submit" size="sm" tone="primary" icon={Plug} busy={busy} disabled={!ready}>
              {t("services.mcp.connect")}
            </Button>
          </div>
        </form>
      </Group>
    </Section>
  );
}

interface Found {
  readonly source: McpImportSource;
  readonly agentId: AgentId;
  readonly servers: readonly McpCandidate[];
}

function McpImport({ connected, onChanged }: { readonly connected: readonly McpServer[]; readonly onChanged: () => void }) {
  const runtime = useRuntime();
  const { t } = useI18n();
  const mainAgentId = useWorkspace((state) => state.mainAgentId);
  const [source, setSource] = useState<McpImportSource>("claude");
  const [chosenAgent, setChosenAgent] = useState<AgentId | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const [finding, setFinding] = useState(false);
  const [connecting, setConnecting] = useState<ReadonlySet<string>>(new Set());
  const generation = useRef(0);
  const agentId = chosenAgent ?? mainAgentId;

  const isConnected = (candidate: McpCandidate) =>
    connected.some((server) => server.agentId === candidate.agentId && server.name === candidate.name);
  const waiting = found ? found.servers.filter((candidate) => !isConnected(candidate)) : [];

  const find = async () => {
    if (!agentId) return;
    const ticket = ++generation.current;
    setFinding(true);
    setFound(null);
    const servers = await runtime.services.run((services) => services.importMcp(source, agentId));
    if (ticket !== generation.current) return;
    setFinding(false);
    if (servers) setFound({ source, agentId, servers });
  };

  const connect = async (candidates: readonly McpCandidate[]) => {
    if (candidates.length === 0) return;
    setConnecting((current) => new Set([...current, ...candidates.map((candidate) => candidate.name)]));
    let done = 0;
    for (const candidate of candidates) {
      const ok = await runtime.services.attempt(
        (services) => services.connectMcp(candidate.agentId, candidate.name, candidate.transport),
        candidates.length === 1 ? t("services.mcp.connected", { name: candidate.name }) : undefined,
      );
      if (ok) done += 1;
      setConnecting((current) => {
        const next = new Set(current);
        next.delete(candidate.name);
        return next;
      });
    }
    if (candidates.length > 1 && done > 0) runtime.view.toast(t("services.mcp.importConnected", { count: done }));
    onChanged();
  };

  const reset = () => {
    generation.current += 1;
    setFinding(false);
    setFound(null);
  };

  const sourceName = t(`services.imports.from.${found?.source ?? source}`);

  return (
    <Group title={t("services.mcp.import")} detail={t("services.mcp.importDetail")}>
      <div className="ed-form">
        <Segmented
          label={t("services.mcp.importSource")}
          value={source}
          options={IMPORT_SOURCES.map((value) => ({ value, label: t(`services.imports.from.${value}`) }))}
          onChange={(value) => {
            setSource(value);
            reset();
          }}
        />
        <div className="ed-form__row">
          <AgentSelect
            value={agentId}
            label={t("services.mcp.agent")}
            onChange={(value) => {
              setChosenAgent(value);
              reset();
            }}
          />
        </div>
        <p className="ed-field__hint">{t("services.mcp.importSkipped")}</p>
        <div className="ed-form__actions">
          <Button size="sm" icon={Search} busy={finding} disabled={!agentId} onClick={() => void find()}>
            {t("services.mcp.importFind")}
          </Button>
          {waiting.length > 1 ? (
            <Button size="sm" tone="primary" icon={PlugZap} busy={connecting.size > 0} onClick={() => void connect(waiting)}>
              {t("services.mcp.importConnectAll", { count: waiting.length })}
            </Button>
          ) : null}
        </div>
      </div>
      {found && found.servers.length === 0 ? <Empty>{t("services.mcp.importNone", { source: sourceName })}</Empty> : null}
      {found && found.servers.length > 0 ? (
        <Rows label={t("services.mcp.importFound", { count: found.servers.length, source: sourceName })}>
          {found.servers.map((candidate) => {
            const linked = isConnected(candidate);
            return (
              <Row
                key={candidate.name}
                title={candidate.name}
                meta={candidate.transport.kind === "stdio" ? t("services.mcp.stdio") : t("services.mcp.http")}
                body={<code className="ed-code ed-row__text ed-row__text--clamp">{describeTransport(candidate.transport)}</code>}
                aside={
                  linked ? (
                    <span className="ed-chip" data-tone="ok">
                      {t("services.mcp.importAlready")}
                    </span>
                  ) : null
                }
                actions={
                  linked ? null : (
                    <Button size="sm" icon={Plug} busy={connecting.has(candidate.name)} onClick={() => void connect([candidate])}>
                      {t("services.mcp.connect")}
                    </Button>
                  )
                }
              />
            );
          })}
        </Rows>
      ) : null}
    </Group>
  );
}
