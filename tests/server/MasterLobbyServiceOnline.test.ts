import EventEmitter from "events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MasterLobbyService } from "../../src/server/MasterLobbyService";
import { ServerEnv } from "../../src/server/ServerEnv";

vi.mock("../../src/server/Logger", () => ({
  logger: { child: () => ({ error: vi.fn(), info: vi.fn() }) },
}));
vi.mock("../../src/server/PollingLoop", () => ({ startPolling: vi.fn() }));

function createMockWorker() {
  const emitter = new EventEmitter() as EventEmitter & {
    send: ReturnType<typeof vi.fn>;
  };
  emitter.send = vi.fn();
  return emitter;
}

// OPENLINKD: GET /api/online. Each worker reports its visitors on the home
// screen and its connected game clients; the master sums them and finds the
// soonest scheduled public lobby.
describe("MasterLobbyService.onlineSnapshot", () => {
  let service: MasterLobbyService;

  beforeEach(() => {
    vi.stubEnv("DOMAIN", "localhost");
    vi.spyOn(ServerEnv, "numWorkers").mockReturnValue(2);
    const playlist = { gameConfig: vi.fn(async () => ({})) };
    const log = { info: vi.fn(), error: vi.fn() } as any;
    service = new MasterLobbyService(playlist as any, log);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("is empty before any worker reports", () => {
    expect(service.onlineSnapshot(1000)).toEqual({
      players: 0,
      menu: 0,
      inGame: 0,
      next: null,
    });
  });

  it("sums menu visitors and game clients across workers", () => {
    const w0 = createMockWorker();
    const w1 = createMockWorker();
    service.registerWorker(0, w0 as any);
    service.registerWorker(1, w1 as any);
    w0.emit("message", {
      type: "lobbyList",
      lobbies: [],
      online: { menu: 3, inGame: 10 },
    });
    w1.emit("message", {
      type: "lobbyList",
      lobbies: [],
      online: { menu: 2, inGame: 0 },
    });
    expect(service.onlineSnapshot(1000)).toMatchObject({
      players: 15,
      menu: 5,
      inGame: 10,
    });
    w1.emit("message", {
      type: "lobbyList",
      lobbies: [],
      online: { menu: 0, inGame: 1 },
    });
    expect(service.onlineSnapshot(1000).players).toBe(14);
  });

  it("counts a worker that reports no online block (older build) as zero and forgets a dead worker", () => {
    const w0 = createMockWorker();
    service.registerWorker(0, w0 as any);
    w0.emit("message", { type: "lobbyList", lobbies: [] });
    expect(service.onlineSnapshot(1000).players).toBe(0);
    w0.emit("message", {
      type: "lobbyList",
      lobbies: [],
      online: { menu: 4, inGame: 4 },
    });
    expect(service.onlineSnapshot(1000).players).toBe(8);
    service.removeWorker(0);
    expect(service.onlineSnapshot(1000).players).toBe(0);
  });

  it("picks the soonest countdown among ffa and team lobbies", () => {
    const w0 = createMockWorker();
    service.registerWorker(0, w0 as any);
    w0.emit("message", {
      type: "lobbyList",
      lobbies: [
        {
          gameID: "FFA00001",
          publicGameType: "ffa",
          numClients: 0,
          startsAt: 90_000,
        },
        {
          gameID: "TEAM0001",
          publicGameType: "team",
          numClients: 0,
          startsAt: 60_000,
        },
        {
          gameID: "SPEC0001",
          publicGameType: "special",
          numClients: 0,
          startsAt: 10_000,
        },
        {
          gameID: "FFA00002",
          publicGameType: "ffa",
          numClients: 0,
          createdAt: 2,
        },
      ],
    });
    expect(service.onlineSnapshot(50_000).next).toEqual({
      startsAt: 60_000,
      type: "team",
      gameID: "TEAM0001",
    });
  });

  it("ignores countdowns that already ended and lobbies with none", () => {
    const w0 = createMockWorker();
    service.registerWorker(0, w0 as any);
    w0.emit("message", {
      type: "lobbyList",
      lobbies: [
        {
          gameID: "OLD00001",
          publicGameType: "ffa",
          numClients: 0,
          startsAt: 1_000,
        },
        {
          gameID: "NEW00001",
          publicGameType: "ffa",
          numClients: 0,
          createdAt: 3,
        },
      ],
    });
    expect(service.onlineSnapshot(50_000).next).toBeNull();
  });
});
