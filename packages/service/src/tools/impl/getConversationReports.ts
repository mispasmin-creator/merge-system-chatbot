/**
 * get_conversation_reports — retrieves previously generated reports in the
 * current conversation (e.g. "Where is my PDF?") and can optionally re-export
 * the latest report's saved dataset in another format ("Now give me the same
 * report in Excel") without re-querying or hallucinating links.
 */
import { z } from "zod";
import { registerTool } from "../registry.js";
import { optionalNullable, defaultedNullable } from "../openAiSafeTypes.js";
import {
  buildReportDownloadUrl,
  generateAndStoreReports,
  isFirmScopeAuthorized,
  recordGeneratedArtifact,
  type ReportArtifactMeta,
  type ReportFormat,
  type ReportSpecInput,
} from "../../reports/artifacts.js";

const ArgsSchema = z
  .object({
    format: defaultedNullable(z.enum(["any", "pdf", "xlsx"]), "any"),
    exportAs: optionalNullable(z.enum(["pdf", "xlsx", "both"])),
    artifactId: optionalNullable(z.string().max(64)),
  })
  .strict();

registerTool({
  name: "get_conversation_reports",
  description:
    "Looks up non-expired PDF or Excel reports already generated in this conversation " +
    "(for follow-ups like 'Where is my PDF?' or 'Give me the link again'). Also supports " +
    "re-exporting the most recent report in another format by setting exportAs to 'xlsx', " +
    "'pdf', or 'both' when the user says 'give me the same report in Excel'.",
  argsSchema: ArgsSchema,
  systems: "any",
  async handler(args, ctx) {
    if (!ctx.conversationId || !ctx.chat?.reportArtifact?.findMany) {
      return {
        artifacts: [],
        rowCount: 0,
        truncated: false,
        note: "No conversation report history is available in this context.",
      };
    }

    const now = new Date();
    const candidates = await ctx.chat.reportArtifact.findMany({
      where: {
        conversationId: ctx.conversationId,
        loginId: ctx.scope.loginId,
        expiresAt: { gt: now },
        ...(args.artifactId ? { id: args.artifactId } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        title: true,
        filename: true,
        format: true,
        mimeType: true,
        rowCount: true,
        firmScopeJson: true,
        specJson: true,
        resultSetRefId: true,
        createdAt: true,
        expiresAt: true,
        payload: true,
      },
    });

    const authorized = candidates.filter((a) => isFirmScopeAuthorized(a.firmScopeJson, ctx.scope));
    if (authorized.length === 0) {
      return {
        artifacts: [],
        rowCount: 0,
        truncated: false,
        note: "No active reports were found in this conversation. Ask me to generate a new report first.",
      };
    }

    // Re-export request ("Now give me the same report in Excel")
    if (args.exportAs) {
      const source = authorized.find((a) => a.specJson && a.resultSetRefId) ?? authorized[0]!;
      const targetFormats: ReportFormat[] =
        args.exportAs === "both" ? ["pdf", "xlsx"] : [args.exportAs];

      const existingSameData = source.resultSetRefId
        ? authorized.filter((a) => a.resultSetRefId === source.resultSetRefId)
        : [source];

      const toGenerate: ReportFormat[] = [];
      const resultArtifacts: ReportArtifactMeta[] = [];

      for (const fmt of targetFormats) {
        const match = existingSameData.find((a) => a.format === fmt);
        if (match) {
          const meta: ReportArtifactMeta = {
            artifactId: match.id,
            title: match.title,
            filename: match.filename,
            format: fmt,
            mimeType: match.mimeType,
            downloadUrl: buildReportDownloadUrl(match.id, fmt),
            rowCount: match.rowCount,
            sizeBytes: match.payload.length,
            expiresAt: match.expiresAt.toISOString(),
          };
          resultArtifacts.push(meta);
          recordGeneratedArtifact(ctx, meta);
        } else {
          toGenerate.push(fmt);
        }
      }

      if (toGenerate.length > 0) {
        if (!source.specJson || !source.resultSetRefId || !ctx.chat?.conversationResultSet?.findFirst) {
          return {
            artifacts: resultArtifacts,
            rowCount: resultArtifacts.length,
            truncated: false,
            error: "The original report dataset is no longer cached. Please ask me to fetch the data and generate the report again.",
          };
        }

        const savedSet = await ctx.chat.conversationResultSet.findFirst({
          where: {
            id: source.resultSetRefId,
            conversationId: ctx.conversationId,
            loginId: ctx.scope.loginId,
            expiresAt: { gt: now },
          },
        });

        if (!savedSet || !isFirmScopeAuthorized(savedSet.firmScopeJson, ctx.scope)) {
          return {
            artifacts: resultArtifacts,
            rowCount: resultArtifacts.length,
            truncated: false,
            error: "The original report dataset has expired or is outside your current firm access. Please generate a fresh report.",
          };
        }

        const specInput = JSON.parse(source.specJson) as ReportSpecInput;
        const rows = JSON.parse(savedSet.rowsJson) as Array<Record<string, unknown>>;

        const generated = await generateAndStoreReports({
          specInput,
          rows,
          formats: toGenerate,
          ctx,
          sourceToolName: savedSet.toolName,
          existingResultSetRefId: savedSet.id,
        });
        resultArtifacts.push(...generated.artifacts);
      }

      return {
        artifacts: resultArtifacts,
        rowCount: resultArtifacts.length,
        truncated: false,
      };
    }

    // Plain lookup ("Where is my PDF?")
    const filtered =
      args.format === "any" ? authorized : authorized.filter((a) => a.format === args.format);

    if (filtered.length === 0) {
      return {
        artifacts: [],
        rowCount: 0,
        truncated: false,
        note: `No ${args.format.toUpperCase()} report was generated in this conversation yet. I can generate one from your latest report if you'd like.`,
      };
    }

    const metas: ReportArtifactMeta[] = filtered.map((a) => {
      const fmt = (a.format === "xlsx" ? "xlsx" : "pdf") as ReportFormat;
      const meta: ReportArtifactMeta = {
        artifactId: a.id,
        title: a.title,
        filename: a.filename,
        format: fmt,
        mimeType: a.mimeType,
        downloadUrl: buildReportDownloadUrl(a.id, fmt),
        rowCount: a.rowCount,
        sizeBytes: a.payload.length,
        expiresAt: a.expiresAt.toISOString(),
      };
      recordGeneratedArtifact(ctx, meta);
      return meta;
    });

    return {
      artifacts: metas,
      rowCount: metas.length,
      truncated: false,
    };
  },
});
