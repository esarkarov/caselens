import type {
  ReadToolName,
  ReadToolResult,
  SurfaceToolResult,
  TabularData,
} from '@caselens/contracts';

export interface CaseDataPort {
  getCase(): Promise<TabularData>;
  getOrder(): Promise<TabularData>;
  getShipmentEvents(): Promise<TabularData>;
  getCustomerHistory(): Promise<TabularData>;
}

export interface StoreDatasetInput extends TabularData {
  readonly toolName: ReadToolName;
}

export interface DatasetPort {
  store(input: StoreDatasetInput): Promise<ReadToolResult>;
}

export interface PolicyClauseHit {
  readonly clauseId: string;
  readonly clauseKey: string;
  readonly title: string;
  readonly text: string;
}

export interface PolicyPort {
  getActiveVersion(): Promise<{ readonly id: string } | null>;
  searchPolicy(query: string): Promise<readonly PolicyClauseHit[]>;
}

export interface CurrentSurface {
  readonly surfaceId: string;
  readonly rev: number;
}

export interface SurfacePort {
  getCurrent(): Promise<CurrentSurface | null>;
  publish(surface: unknown): Promise<SurfaceToolResult>;
  patch(patch: unknown): Promise<SurfaceToolResult>;
}

export interface AgentPorts {
  readonly caseData: CaseDataPort;
  readonly datasets: DatasetPort;
  readonly policy: PolicyPort;
  readonly surface: SurfacePort;
}
