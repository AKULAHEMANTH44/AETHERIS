import type { PortAllocationEntry } from './runtimeTypes.js';

/**
 * Port Management Engine — tracks loopback port ownership, detects conflicts
 * and stale allocations, supports fallback selection, and NEVER terminates
 * unrelated host processes.
 */
export class PortManager {
  private allocations = new Map<number, PortAllocationEntry>();

  list(): PortAllocationEntry[] {
    return Array.from(this.allocations.values()).sort((a, b) => a.port - b.port);
  }

  getOwner(port: number): PortAllocationEntry | undefined {
    const entry = this.allocations.get(port);
    return entry ? { ...entry } : undefined;
  }

  isAllocated(port: number): boolean {
    return this.allocations.has(port);
  }

  allocate(params: {
    serviceId: string;
    serviceName: string;
    preferredPort: number;
    processId?: string | null;
    allowFallback?: boolean;
    busyPorts?: Set<number>;
  }): { ok: true; allocation: PortAllocationEntry; usedFallback: boolean } | { ok: false; error: string; conflictOwner?: string } {
    const { serviceId, serviceName, preferredPort, processId = null, allowFallback = false, busyPorts } = params;
    const isOccupied = (p: number) => {
      const existing = this.allocations.get(p);
      if (existing && existing.serviceId !== serviceId) return true;
      if (busyPorts?.has(p)) return true;
      return false;
    };

    if (!Number.isFinite(preferredPort) || preferredPort < 1 || preferredPort > 65535) {
      return { ok: false, error: `Invalid port number ${preferredPort}. Must be 1..65535.` };
    }

    if (!isOccupied(preferredPort)) {
      const alloc: PortAllocationEntry = {
        port: preferredPort,
        host: '127.0.0.1',
        serviceId,
        serviceName,
        processId,
        allocatedAt: Date.now(),
        listening: false,
        stale: false,
      };
      this.allocations.set(preferredPort, alloc);
      return { ok: true, allocation: { ...alloc }, usedFallback: false };
    }

    if (!allowFallback) {
      const owner = this.allocations.get(preferredPort);
      return {
        ok: false,
        error: owner
          ? `Port ${preferredPort} is already allocated to service "${owner.serviceName}" (${owner.serviceId}).`
          : `Port ${preferredPort} is occupied by an external process. Aetheris will not terminate unrelated processes.`,
        conflictOwner: owner?.serviceId ?? 'external_process',
      };
    }

    for (let p = preferredPort + 1; p <= Math.min(preferredPort + 40, 65535); p++) {
      if (!isOccupied(p)) {
        const alloc: PortAllocationEntry = {
          port: p,
          host: '127.0.0.1',
          serviceId,
          serviceName,
          processId,
          allocatedAt: Date.now(),
          listening: false,
          stale: false,
        };
        this.allocations.set(p, alloc);
        return { ok: true, allocation: { ...alloc }, usedFallback: true };
      }
    }

    return { ok: false, error: `No available loopback fallback port found near ${preferredPort}.` };
  }

  markListening(port: number, listening: boolean): void {
    const entry = this.allocations.get(port);
    if (entry) {
      entry.listening = listening;
      if (listening) entry.stale = false;
    }
  }

  releaseByService(serviceId: string): number {
    let released = 0;
    for (const [port, entry] of this.allocations.entries()) {
      if (entry.serviceId === serviceId) {
        this.allocations.delete(port);
        released += 1;
      }
    }
    return released;
  }

  detectStale(activeServiceIds: Set<string>): PortAllocationEntry[] {
    const stale: PortAllocationEntry[] = [];
    for (const entry of this.allocations.values()) {
      if (!activeServiceIds.has(entry.serviceId)) {
        entry.stale = true;
        entry.listening = false;
        stale.push({ ...entry });
      }
    }
    return stale;
  }

  clear(): void {
    this.allocations.clear();
  }
}

export const portManager = new PortManager();
