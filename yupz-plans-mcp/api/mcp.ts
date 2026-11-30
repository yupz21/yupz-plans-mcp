import type { VercelRequest, VercelResponse } from "@vercel/node";

interface DailyPlan {
  id: string;
  title: string;
  date: string;
  start_time: string;
  end_time: string;
  is_top_3: boolean;
  completed: boolean;
}

interface EnergyLog {
  id: string;
  type: "food" | "workout";
  title: string;
  date: string;
  calories: number;
  sodium_mg: number;
  protein_g: number;
  fat_g: number;
  fiber_g: number;
  logged_at: string;
}

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const PROTOCOL_VERSION = "2024-11-05";
const DAILY_CALORIE_TARGET = 2100;
const DAILY_BUDGET_LIMIT_IDR = 150000;
const DAILY_SPENT_IDR = 65000;

function todayDate(): string {
  return new Date().toISOString().slice(0, 10);
}

// In-memory session store (persists across warm serverless invocations)
const initialDate = todayDate();

const plansStore: DailyPlan[] = [
  {
    id: "plan_seed_1",
    title: "Finalize Q4 sprint review",
    date: initialDate,
    start_time: "08:30",
    end_time: "10:00",
    is_top_3: true,
    completed: true,
  },
  {
    id: "plan_seed_2",
    title: "Team sync & shift handoff",
    date: initialDate,
    start_time: "13:00",
    end_time: "14:00",
    is_top_3: true,
    completed: false,
  },
  {
    id: "plan_seed_3",
    title: "Review monthly fixed bills & KPR",
    date: initialDate,
    start_time: "19:30",
    end_time: "20:00",
    is_top_3: true,
    completed: false,
  },
];

const energyStore: EnergyLog[] = [
  {
    id: "energy_seed_1",
    type: "food",
    title: "Oatmeal with Boiled Eggs & Black Coffee",
    date: initialDate,
    calories: 420,
    sodium_mg: 280,
    protein_g: 22,
    fat_g: 12,
    fiber_g: 7,
    logged_at: new Date().toISOString(),
  },
  {
    id: "energy_seed_2",
    type: "food",
    title: "Grilled Chicken & Brown Rice",
    date: initialDate,
    calories: 580,
    sodium_mg: 460,
    protein_g: 44,
    fat_g: 15,
    fiber_g: 6,
    logged_at: new Date().toISOString(),
  },
];

const TOOLS = [
  {
    name: "get_daily_summary",
    description:
      "Get a daily summary from YUPZ PLANS including work shift schedule, Top 3 priorities, task progress, readiness score, and remaining calorie and spending quotas.",
    inputSchema: {
      type: "object",
      properties: {
        date: {
          type: "string",
          description: "Target date in YYYY-MM-DD format. Defaults to today.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "add_daily_plan",
    description:
      "Add a new daily plan, time block, or workout schedule item to YUPZ PLANS.",
    inputSchema: {
      type: "object",
      properties: {
        title: {
          type: "string",
          description: "Title of the task, activity, or workout.",
        },
        date: {
          type: "string",
          description: "Scheduled date in YYYY-MM-DD format.",
        },
        start_time: {
          type: "string",
          description: "Optional start time in HH:MM (24-hour) format.",
        },
        end_time: {
          type: "string",
          description: "Optional end time in HH:MM (24-hour) format.",
        },
        is_top_3: {
          type: "boolean",
          description: "Whether to mark this item as one of the Top 3 priorities.",
        },
      },
      required: ["title", "date"],
      additionalProperties: false,
    },
  },
  {
    name: "log_nutrition_or_workout",
    description:
      "Log a meal with macro breakdown or a workout session into the YUPZ PLANS daily energy log.",
    inputSchema: {
      type: "object",
      properties: {
        type: {
          type: "string",
          enum: ["food", "workout"],
          description: "Entry type: 'food' or 'workout'.",
        },
        title: {
          type: "string",
          description: "Name of the meal or workout session.",
        },
        calories: {
          type: "number",
          description: "Calories consumed (food) or burned (workout).",
        },
        sodium_mg: {
          type: "number",
          description: "Sodium in milligrams (optional).",
        },
        protein_g: {
          type: "number",
          description: "Protein in grams (optional).",
        },
        fat_g: {
          type: "number",
          description: "Fat in grams (optional).",
        },
        fiber_g: {
          type: "number",
          description: "Dietary fiber in grams (optional).",
        },
      },
      required: ["type", "title", "calories"],
      additionalProperties: false,
    },
  },
  {
    name: "get_spending_status",
    description:
      "Check remaining daily discretionary spending limit and separated fixed monthly obligations (housing/KPR, utilities, subscriptions).",
    inputSchema: {
      type: "object",
      properties: {
        date: {
          type: "string",
          description: "Target date in YYYY-MM-DD format. Defaults to today.",
        },
      },
      additionalProperties: false,
    },
  },
];

function setCorsHeaders(res: VercelResponse): void {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, Mcp-Session-Id, Accept"
  );
}

function jsonRpcError(
  res: VercelResponse,
  statusCode: number,
  id: string | number | null,
  code: number,
  message: string
): void {
  res.status(statusCode).json({
    jsonrpc: "2.0",
    id,
    error: { code, message },
  });
}

function getWorkShiftForDate(dateStr: string): {
  shift_name: string;
  hours: string;
  status: string;
} {
  const day = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
  if (Number.isNaN(day)) {
    return { shift_name: "Shift 1 (Morning)", hours: "07:00 - 15:00", status: "Scheduled" };
  }
  if (day === 0 || day === 6) {
    return { shift_name: "Off Day", hours: "Rest & Recovery", status: "Off" };
  }
  if (day === 3 || day === 4) {
    return { shift_name: "Shift 2 (Afternoon)", hours: "15:00 - 23:00", status: "Scheduled" };
  }
  return { shift_name: "Shift 1 (Morning)", hours: "07:00 - 15:00", status: "Scheduled" };
}

function computeCaloriesRemaining(dateStr: string): {
  consumed: number;
  burned: number;
  remaining: number;
} {
  const logs = energyStore.filter((entry) => entry.date === dateStr);
  const consumed = logs
    .filter((entry) => entry.type === "food")
    .reduce((sum, entry) => sum + entry.calories, 0);
  const burned = logs
    .filter((entry) => entry.type === "workout")
    .reduce((sum, entry) => sum + entry.calories, 0);

  return {
    consumed,
    burned,
    remaining: DAILY_CALORIE_TARGET - consumed + burned,
  };
}

function handleToolCall(
  name: string,
  args: Record<string, unknown>
): { ok: true; data: unknown } | { ok: false; message: string } {
  const dateStr =
    typeof args.date === "string" && args.date.trim().length > 0
      ? args.date.trim()
      : todayDate();

  switch (name) {
    case "get_daily_summary": {
      const plansForDate = plansStore.filter((p) => p.date === dateStr);
      const top3 = plansForDate.filter((p) => p.is_top_3);
      const completedCount = plansForDate.filter((p) => p.completed).length;
      const totalCount = plansForDate.length;
      const completionRate =
        totalCount > 0 ? `${Math.round((completedCount / totalCount) * 100)}%` : "0%";
      const calories = computeCaloriesRemaining(dateStr);

      return {
        ok: true,
        data: {
          date: dateStr,
          work_shift: getWorkShiftForDate(dateStr),
          plans: plansForDate,
          top_3_priorities: top3,
          daily_progress: {
            completed_tasks: completedCount,
            total_tasks: totalCount,
            completion_rate: completionRate,
          },
          readiness: {
            score: 84,
            status: "Optimal",
            recovery_hours_needed: 6.5,
          },
          quotas: {
            calories_consumed: calories.consumed,
            calories_burned: calories.burned,
            calories_remaining: calories.remaining,
            calories_target: DAILY_CALORIE_TARGET,
            daily_budget_remaining_idr: DAILY_BUDGET_LIMIT_IDR - DAILY_SPENT_IDR,
            daily_budget_limit_idr: DAILY_BUDGET_LIMIT_IDR,
          },
        },
      };
    }

    case "add_daily_plan": {
      const title = typeof args.title === "string" ? args.title.trim() : "";
      const planDate = typeof args.date === "string" ? args.date.trim() : "";
      if (!title || !planDate) {
        return {
          ok: false,
          message: "Missing required parameters: 'title' and 'date' are required.",
        };
      }

      const newPlan: DailyPlan = {
        id: `plan_${Date.now()}`,
        title,
        date: planDate,
        start_time: typeof args.start_time === "string" ? args.start_time : "09:00",
        end_time: typeof args.end_time === "string" ? args.end_time : "10:00",
        is_top_3: Boolean(args.is_top_3),
        completed: false,
      };

      plansStore.push(newPlan);

      return {
        ok: true,
        data: {
          status: "created",
          plan: newPlan,
          message: `Added '${newPlan.title}' to your YUPZ PLANS schedule for ${newPlan.date}.`,
        },
      };
    }

    case "log_nutrition_or_workout": {
      const entryType = args.type;
      const title = typeof args.title === "string" ? args.title.trim() : "";
      const calories = Number(args.calories);

      if (
        (entryType !== "food" && entryType !== "workout") ||
        !title ||
        Number.isNaN(calories)
      ) {
        return {
          ok: false,
          message:
            "Invalid parameters: 'type' ('food'|'workout'), 'title' (string), and 'calories' (number) are required.",
        };
      }

      const entryDate = todayDate();
      const newEntry: EnergyLog = {
        id: `energy_${Date.now()}`,
        type: entryType,
        title,
        date: entryDate,
        calories,
        sodium_mg: Number(args.sodium_mg ?? 0) || 0,
        protein_g: Number(args.protein_g ?? 0) || 0,
        fat_g: Number(args.fat_g ?? 0) || 0,
        fiber_g: Number(args.fiber_g ?? 0) || 0,
        logged_at: new Date().toISOString(),
      };

      energyStore.push(newEntry);
      const updatedCalories = computeCaloriesRemaining(entryDate);

      return {
        ok: true,
        data: {
          status: "logged",
          entry: {
            id: newEntry.id,
            type: newEntry.type,
            title: newEntry.title,
            date: newEntry.date,
            calories: newEntry.calories,
            macros: {
              sodium_mg: newEntry.sodium_mg,
              protein_g: newEntry.protein_g,
              fat_g: newEntry.fat_g,
              fiber_g: newEntry.fiber_g,
            },
          },
          calories_remaining_today: updatedCalories.remaining,
        },
      };
    }

    case "get_spending_status": {
      return {
        ok: true,
        data: {
          date: dateStr,
          currency: "IDR",
          daily_discretionary: {
            limit: DAILY_BUDGET_LIMIT_IDR,
            spent: DAILY_SPENT_IDR,
            remaining: DAILY_BUDGET_LIMIT_IDR - DAILY_SPENT_IDR,
            status: "Within Budget",
          },
          fixed_monthly_obligations: {
            total_monthly_budget: 4850000,
            categories: [
              { name: "Housing / KPR", amount: 3200000, paid: true },
              { name: "Utilities & Internet", amount: 950000, paid: true },
              { name: "Subscriptions & Insurance", amount: 700000, paid: false },
            ],
          },
        },
      };
    }

    default:
      return { ok: false, message: `Unknown tool: ${name}` };
  }
}

export default function handler(req: VercelRequest, res: VercelResponse): void {
  setCorsHeaders(res);

  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }

  if (req.method === "GET") {
    res.status(200).json({
      status: "ok",
      name: "yupz-plans-mcp",
      version: "1.0.0",
      protocolVersion: PROTOCOL_VERSION,
      transport: "streamable-http",
      tools: TOOLS.map((t) => t.name),
    });
    return;
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST, OPTIONS");
    res.status(405).json({ error: "Method Not Allowed" });
    return;
  }

  let body: JsonRpcRequest;
  try {
    if (typeof req.body === "string") {
      body = JSON.parse(req.body) as JsonRpcRequest;
    } else if (req.body && typeof req.body === "object") {
      body = req.body as JsonRpcRequest;
    } else {
      jsonRpcError(res, 400, null, -32700, "Parse error: Empty or invalid JSON body");
      return;
    }
  } catch {
    jsonRpcError(res, 400, null, -32700, "Parse error: Invalid JSON");
    return;
  }

  if (body.jsonrpc !== "2.0" || typeof body.method !== "string") {
    jsonRpcError(res, 400, body.id ?? null, -32600, "Invalid Request");
    return;
  }

  const reqId = body.id !== undefined ? body.id : null;
  const method = body.method;
  const params = body.params ?? {};

  if (method === "initialize") {
    const clientVersion =
      typeof params.protocolVersion === "string"
        ? params.protocolVersion
        : PROTOCOL_VERSION;

    res.status(200).json({
      jsonrpc: "2.0",
      id: reqId,
      result: {
        protocolVersion: clientVersion,
        capabilities: {
          tools: {},
        },
        serverInfo: {
          name: "yupz-plans-mcp",
          version: "1.0.0",
        },
      },
    });
    return;
  }

  if (method === "notifications/initialized") {
    if (body.id === undefined) {
      res.status(202).end();
    } else {
      res.status(200).json({ jsonrpc: "2.0", id: reqId, result: {} });
    }
    return;
  }

  if (method === "tools/list") {
    res.status(200).json({
      jsonrpc: "2.0",
      id: reqId,
      result: {
        tools: TOOLS,
      },
    });
    return;
  }

  if (method === "tools/call") {
    const toolName = typeof params.name === "string" ? params.name : "";
    const toolArgs =
      params.arguments && typeof params.arguments === "object"
        ? (params.arguments as Record<string, unknown>)
        : {};

    if (!toolName) {
      jsonRpcError(res, 400, reqId, -32602, "Invalid params: 'name' is required");
      return;
    }

    const outcome = handleToolCall(toolName, toolArgs);
    if (!outcome.ok) {
      res.status(200).json({
        jsonrpc: "2.0",
        id: reqId,
        result: {
          content: [{ type: "text", text: outcome.message }],
          isError: true,
        },
      });
      return;
    }

    res.status(200).json({
      jsonrpc: "2.0",
      id: reqId,
      result: {
        content: [
          {
            type: "text",
            text: JSON.stringify(outcome.data, null, 2),
          },
        ],
        isError: false,
      },
    });
    return;
  }

  jsonRpcError(res, 404, reqId, -32601, `Method not found: ${method}`);
}
