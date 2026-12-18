import { Plug, Unplug } from "lucide-react";
import { useState, type FormEvent } from "react";
import type { McpTransport } from "../../../data/ServicesSource";
import type { AgentId } from "../../../data/types";
import { useI18n, useRuntime, useWorkspace } from "../../../runtime/context";
import { Button } from "../../common/Button";
import { Segmented } from "../../common/Segmented";
import { splitArguments } from "./arguments";
import { AgentSelect, Empty, Group, Row, Rows, Section, ServiceStatus, useServiceData } from "./kit";

const NAME = /^[a-z][a-z0-9-]{0,39}$/;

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
