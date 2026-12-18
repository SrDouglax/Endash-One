import { FolderInput, RefreshCw, RotateCw, Trash } from "lucide-react";
import { useState, type FormEvent } from "react";
import type { PluginStatus } from "../../../data/ServicesSource";
import { useI18n, useRuntime } from "../../../runtime/context";
import { Button, IconButton } from "../../common/Button";
import { Empty, Group, Row, Rows, Section, ServiceStatus, Toggle, useServiceData } from "./kit";

const TONES: Readonly<Record<PluginStatus, "ok" | "warn" | "danger" | "muted">> = {
  running: "ok",
  starting: "muted",
  restarting: "warn",
  disabled: "muted",
  blocked: "danger",
  failed: "danger",
};

function shortId(id: string): string {
  return id.split(".").pop() ?? id;
}

export function ExtensionsSection() {
  const { t } = useI18n();
  return (
    <Section id="ed-extensions-title" title={t("services.extensions.title")} detail={t("services.extensions.detail")}>
      <ThemeGroup />
      <PluginGroup />
      <SkillGroup />
      <FeatureGroup />
    </Section>
  );
}

function PluginGroup() {
  const runtime = useRuntime();
  const { t, text } = useI18n();
  const plugins = useServiceData(["plugins"], (source) => source.listPlugins());
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState(false);

  const install = async (event: FormEvent) => {
    event.preventDefault();
    if (!path.trim()) return;
    setBusy(true);
    const ok = await runtime.services.attempt((source) => source.installPlugin(path.trim()), t("services.extensions.installed"));
    setBusy(false);
    if (ok) setPath("");
  };

  return (
    <Group title={t("services.extensions.plugins")}>
      <ServiceStatus service={plugins} />
      <Rows>
        {(plugins.data ?? []).map(({ name: raw, ...plugin }) => ({ ...plugin, name: text({ key: `backend.plugin.${raw}`, fallback: raw }) })).map((plugin) => (
          <Row
            key={plugin.id}
            title={plugin.name}
            meta={[plugin.id, plugin.version, plugin.builtin ? t("services.extensions.builtin") : null].filter(Boolean).join(" · ")}
            body={plugin.reason ? <p className="ed-row__text">{text({ key: `backend.${plugin.reason}`, fallback: plugin.reason })}</p> : null}
            aside={
              <span className="ed-chip" data-tone={TONES[plugin.status]}>
                {t(`services.extensions.status.${plugin.status}`)}
              </span>
            }
            actions={
              <>
                <Toggle
                  checked={plugin.enabled}
                  label={t("services.extensions.enabled")}
                  onChange={(enabled) => void runtime.services.attempt((source) => source.setPluginEnabled(plugin.id, enabled))}
                />
                <IconButton
                  icon={RotateCw}
                  size="sm"
                  label={t("services.extensions.reload", { name: plugin.name })}
                  disabled={!plugin.enabled}
                  onClick={() => void runtime.services.attempt((source) => source.reloadPlugin(plugin.id))}
                />
                {plugin.builtin ? null : (
                  <IconButton
                    icon={Trash}
                    size="sm"
                    label={t("services.extensions.uninstall", { name: plugin.name })}
                    onClick={() => void runtime.services.attempt((source) => source.uninstallPlugin(plugin.id), t("services.extensions.uninstalled", { name: plugin.name }))}
                  />
                )}
              </>
            }
          />
        ))}
      </Rows>
      <form className="ed-form__inline" onSubmit={install}>
        <input
          className="ed-input ed-input--mono"
          value={path}
          placeholder={t("services.extensions.pathPlaceholder")}
          aria-label={t("services.extensions.path")}
          onChange={(event) => setPath(event.target.value)}
        />
        <Button type="submit" size="sm" icon={FolderInput} busy={busy} disabled={!path.trim()}>
          {t("services.extensions.install")}
        </Button>
      </form>
    </Group>
  );
}

function ThemeGroup() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const themes = useServiceData(["themes"], (source) => source.listThemes());
  if (!themes.data) return <ServiceStatus service={themes} />;
  const selected = themes.data.selected;
  const choose = (id: string | null) => void runtime.services.attempt((source) => source.selectTheme(id));
  return (
    <Group title={t("services.extensions.themes")} detail={t("services.extensions.themesDetail")}>
      {selected !== null ? <p className="ed-settings__note">{t("services.extensions.themeReplacesDisplay")}</p> : null}
      <div className="ed-choices" role="radiogroup" aria-label={t("services.extensions.themes")}>
        <label className="ed-choice">
          <input type="radio" name="ed-theme" checked={selected === null} onChange={() => choose(null)} />
          <span className="ed-choice__label">{t("services.extensions.followDisplay")}</span>
        </label>
        {themes.data.themes.map((theme) => (
          <label key={theme.id} className="ed-choice">
            <input type="radio" name="ed-theme" checked={selected === theme.id} onChange={() => choose(theme.id)} />
            <span className="ed-choice__swatch" aria-hidden="true">
              {[theme.colors.background, theme.colors.surface, theme.colors.foreground, theme.colors.focus]
                .filter((color): color is string => Boolean(color))
                .map((color, index) => (
                  <span key={index} className="ed-choice__color" style={{ backgroundColor: color }} />
                ))}
            </span>
            <span className="ed-choice__label">{theme.name}</span>
            <span className="ed-choice__meta">{t(`services.extensions.mode.${theme.mode}`)}</span>
          </label>
        ))}
      </div>
    </Group>
  );
}

function SkillGroup() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const skills = useServiceData(["skills"], (source) => source.listSkills());
  return (
    <Group title={t("services.extensions.skills")}>
      <div className="ed-form__actions ed-form__actions--start">
        <Button size="sm" tone="ghost" icon={RefreshCw} onClick={() => void runtime.services.attempt((source) => source.refreshSkills(), t("services.extensions.skillsRefreshed"))}>
          {t("services.extensions.refreshSkills")}
        </Button>
      </div>
      <ServiceStatus service={skills} />
      {skills.data && skills.data.length === 0 ? <Empty>{t("services.extensions.noSkills")}</Empty> : null}
      <Rows>
        {(skills.data ?? []).map((skill) => (
          <Row
            key={skill.id}
            title={skill.name}
            meta={t(`services.extensions.source.${skill.source}`)}
            body={<p className="ed-row__text ed-row__text--clamp">{skill.description}</p>}
          />
        ))}
      </Rows>
    </Group>
  );
}

function FeatureGroup() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const features = useServiceData(["features"], (source) => source.listFeatures());
  return (
    <Group title={t("services.extensions.features")}>
      <ServiceStatus service={features} />
      {features.data && features.data.length === 0 ? <Empty>{t("services.extensions.noFeatures")}</Empty> : null}
      <div className="ed-toggles">
        {(features.data ?? []).map((feature) => (
          <Toggle
            key={feature.id}
            checked={feature.enabled}
            label={shortId(feature.id)}
            detail={feature.id}
            onChange={(enabled) => void runtime.services.attempt((source) => source.setFeature(feature.id, enabled))}
          />
        ))}
      </div>
    </Group>
  );
}
