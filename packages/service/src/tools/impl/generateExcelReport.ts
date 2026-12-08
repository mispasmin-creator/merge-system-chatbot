/**
 * generate_excel_report — explicit Excel (.xlsx) report generation tool
 * sharing the same validated rendering & storage pipeline as generate_report.
 */
import { z } from "zod";
import { registerTool } from "../registry.js";
import { BaseReportArgsShape, runReportGeneration } from "./generateReport.js";

const ArgsSchema = z.object(BaseReportArgsShape).strict();

registerTool({
  name: "generate_excel_report",
  description:
    "Generates a downloadable Excel (.xlsx) report from data already fetched by other tools THIS TURN " +
    "(referenced via resultSetId, e.g. 'rs_1'). Returns the stored artifact metadata and download URL.",
  argsSchema: ArgsSchema,
  systems: "any",
  async handler(args, ctx) {
    return runReportGeneration(args, ["xlsx"], ctx);
  },
});
