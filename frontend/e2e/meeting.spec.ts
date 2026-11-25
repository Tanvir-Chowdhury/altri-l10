import { chromium, expect, test, type Page } from "@playwright/test"

async function signIn(page: Page, userId: string) {
  await page.goto("/login")
  await page.getByTestId(`login-${userId}`).click()
  await page.waitForURL(/\/teams\//)
}

test("facilitator advances the agenda and a second browser follows", async ({ page: facilitator, baseURL }) => {
  // Second, fully separate browser for the teammate. Playwright records its trace too.
  const other = await chromium.launch({ channel: "chromium" })
  const ctx = await other.newContext({ baseURL })
  const teammate = await ctx.newPage()

  try {
    await signIn(facilitator, "u2") // Blake, Team Member
    await facilitator.goto("/teams/team_lead")
    await facilitator.getByTestId("start-meeting").click()
    await expect(facilitator.getByTestId("meeting-section")).toHaveAttribute("data-section", "scorecard")

    await signIn(teammate, "u3") // Casey, Team Member
    await teammate.goto("/teams/team_lead/meeting")
    await expect(teammate.getByTestId("meeting-section")).toHaveAttribute("data-section", "scorecard")
    await expect(teammate.getByTestId("advance")).toHaveCount(0) // only the facilitator controls the agenda

    // The teammate's join reaches the facilitator live.
    await expect(facilitator.getByTestId("attendees")).toContainText("Casey Cho")

    await facilitator.getByTestId("advance").click()
    await expect(teammate.getByTestId("meeting-section")).toHaveAttribute("data-section", "ids", { timeout: 2_000 })
    await expect(teammate.getByTestId("agenda-scorecard")).toHaveAttribute("data-state", "done")

    await facilitator.getByTestId("advance").click()
    await expect(teammate.getByTestId("meeting-section")).toHaveAttribute("data-section", "conclude", { timeout: 2_000 })

    // A rating from the second browser shows up for the facilitator.
    await teammate.getByTestId("rate-8").click()
    await expect(facilitator.getByTestId("meeting-rating")).toHaveText("8.0", { timeout: 2_000 })

    // A refresh recovers the current state.
    await teammate.reload()
    await expect(teammate.getByTestId("meeting-section")).toHaveAttribute("data-section", "conclude")

    await facilitator.getByTestId("end-meeting").click()
    await expect(teammate.getByTestId("meeting-summary")).toBeVisible({ timeout: 3_000 })
    await expect(teammate.getByTestId("meeting-summary")).toContainText("8.0")
  } finally {
    await other.close()
  }
})
