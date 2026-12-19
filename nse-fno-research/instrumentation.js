export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startDeskJobs } = await import("./desk/jobs.mjs");
  startDeskJobs().catch((error) => {
    console.log(`Desk schedule failed. ${error instanceof Error ? error.message : "Unknown error"}`);
  });
}
