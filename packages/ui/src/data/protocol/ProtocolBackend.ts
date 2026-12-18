import { BackendConnection, type ConnectionProvider } from "./BackendConnection";
import { ModelDirectory } from "./ModelDirectory";
import { ProtocolPreferences } from "./ProtocolPreferences";
import { ProtocolProviderSource } from "./ProtocolProviderSource";
import { ProtocolServicesSource } from "./ProtocolServicesSource";
import { ProtocolWorkspaceSource, type ProtocolWorkspaceOptions } from "./ProtocolWorkspaceSource";

export class ProtocolBackend {
  readonly connection: BackendConnection;
  readonly directory: ModelDirectory;
  readonly workspace: ProtocolWorkspaceSource;
  readonly providers: ProtocolProviderSource;
  readonly services: ProtocolServicesSource;
  readonly preferences: ProtocolPreferences;

  constructor(provider: ConnectionProvider, options: ProtocolWorkspaceOptions = {}) {
    this.connection = new BackendConnection(provider);
    this.directory = new ModelDirectory(this.connection);
    this.workspace = new ProtocolWorkspaceSource(this.connection, this.directory, options);
    this.providers = new ProtocolProviderSource(this.connection, this.directory);
    this.services = new ProtocolServicesSource(this.connection);
    this.preferences = new ProtocolPreferences(this.connection);
  }

  dispose(): void {
    this.preferences.dispose();
    this.connection.close();
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
