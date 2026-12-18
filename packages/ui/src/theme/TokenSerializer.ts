import type { CubicBezier, ThemeTokens } from "./tokens";

export class TokenSerializer {
  constructor(private readonly prefix: string = "ed") {}

  toVariables(tokens: ThemeTokens): Map<string, string> {
    const variables = new Map<string, string>();
    this.addGroup(variables, "color", tokens.color);
    this.addGroup(variables, "type", tokens.typography);
    this.addGroup(variables, "space", tokens.space);
    this.addGroup(variables, "radius", tokens.radius);
    this.addGroup(variables, "shadow", tokens.shadow);
    const motion = tokens.motion;
    variables.set(this.name("duration", "micro"), `${motion.durationMicro}ms`);
    variables.set(this.name("duration", "component"), `${motion.durationComponent}ms`);
    variables.set(this.name("duration", "layout"), `${motion.durationLayout}ms`);
    variables.set(this.name("ease", "out"), this.bezier(motion.easeOut));
    variables.set(this.name("ease", "in"), this.bezier(motion.easeIn));
    variables.set(this.name("ease", "inOut"), this.bezier(motion.easeInOut));
    variables.set(this.name("ease", "settle"), this.bezier(motion.easeSettle));
    return variables;
  }

  private addGroup(target: Map<string, string>, group: string, values: object): void {
    for (const [key, value] of Object.entries(values)) {
      if (typeof value === "string") target.set(this.name(group, key), value);
    }
  }

  private name(group: string, key: string): string {
    const kebab = key.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
    return `--${this.prefix}-${group}-${kebab}`;
  }

  private bezier(curve: CubicBezier): string {
    return `cubic-bezier(${curve.join(", ")})`;
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
