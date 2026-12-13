"""Run from repo root with Python Playwright and Chromium. All requests stay local."""
import asyncio
import hashlib
import json
import re
import shutil
from pathlib import Path
from urllib.parse import urlsplit

from playwright.async_api import async_playwright, expect


async def main():
    data = {
        "meta": {"tournamentDate": "2027-09-04", "eventName": "The 2027 Classic",
                 "format": {"playersPerTeam": 6}, "foursomeTokens": {"fixture": 1}},
        "players": {}, "matches": [],
    }
    for i in range(6):
        for team in ("green", "red"):
            key = f"{team}{i}"
            data["players"][key] = dict(name=key, team=team, captain=i == 0, rank=i+1, pops=0)
    for i in range(3):
        data["matches"].append({
            "id": i+1, "playerIds": [f"green{2*i}", f"red{2*i}"],
            "partnerIds": [f"green{2*i+1}", f"red{2*i+1}"],
            "points": {"holes": {}, "front9": None, "back9": None, "total": None},
        })
    archive = json.loads(Path("history-data.json").read_text())
    archive["tournaments"] = [t for t in archive["tournaments"] if t["year"] == 2026]
    errors, saves = [], []
    allow_first = asyncio.Event()
    connected = True
    origin = "https://local.test/"

    async def serve(route):
        request = route.request
        if not request.url.startswith(origin):
            return await route.abort()
        path = urlsplit(request.url).path[1:] or "index.html"
        if path == "history-data.json":
            return await route.fulfill(json=archive)
        if path == "admin.js":
            # Local fixture credentials only. Never submit the login form to a server.
            digest = hashlib.sha256(b"fixture").hexdigest()
            script = re.sub(r"const ADMIN_PASSWORD_HASH = .*?;", f'const ADMIN_PASSWORD_HASH = "{digest}";',
                            Path(path).read_text())
            return await route.fulfill(body=script, content_type="application/javascript")
        if path == "api/save":
            if not connected:
                return await route.abort()
            body = request.post_data_json
            if body.get("file") == "history-data.json":
                archive.update(body["data"])
                return await route.fulfill(json={"success": True})
            if body.get("foursome") is None:
                assert body["expectedLastUpdated"] == data["meta"]["lastUpdated"]
                data.update(body["data"])
                data["meta"]["lastUpdated"] = "2027-09-04T13:00:00Z"
                return await route.fulfill(json={"success": True, "lastUpdated": data["meta"]["lastUpdated"]})
            match = body["data"]["matches"][0]
            saves.append(match["points"]["holes"])
            if len(saves) == 1:
                await allow_first.wait()
            data["matches"][0] = match
            data["meta"]["lastUpdated"] = f"2027-09-04T12:00:0{len(saves)}Z"
            return await route.fulfill(json={"success": True, "lastUpdated": data["meta"]["lastUpdated"]})
        if path in ("api/data", "data.json"):
            return await route.fulfill(json=data)
        if Path(path).is_file():
            return await route.fulfill(path=path)
        await route.abort()

    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=shutil.which("chromium"))
        page = await browser.new_page(viewport={"width": 390, "height": 844}, service_workers="block")
        page.set_default_timeout(4000)
        page.on("pageerror", lambda error: errors.append(str(error)))
        await page.route("**/*", serve)
        await page.goto(origin + "admin.html?s=fixture")
        await page.click(".fs-btn--l")
        await page.click(".fs-navbtn--next")
        await page.click(".fs-btn--tie")
        await page.click(".fs-navbtn--next")
        allow_first.set()
        await expect(page.locator("#fs-savestatus")).to_have_text("Saved ✓")
        assert saves == [{"1": 1}, {"1": 1, "2": 0.5}], saves
        print("Rapid edits saved in order", saves)
        connected = False
        await page.click(".fs-btn--r")
        await page.click(".fs-navbtn--next")
        await expect(page.locator("#fs-savestatus")).to_have_text("Unsaved")
        await page.reload()
        await expect(page.locator("#fs-savestatus")).to_have_text("Unsaved")
        connected = True
        await page.evaluate("window.dispatchEvent(new Event('online'))")
        await expect(page.locator("#fs-savestatus")).to_have_text("Saved ✓")
        assert saves[-1] == {"1": 1, "2": 0.5, "3": 0}
        print("Failed upload → reload → reconnect", saves[-1])
        await page.goto(origin)
        await expect(page.locator("#round-phase")).to_have_text("Projected points")
        await expect(page.locator("#round-score")).to_have_text("Red 1 – 1 Blue")
        await page.click("#round a")
        await expect(page.locator("#team-green-score")).to_have_text("1.0")
        await page.locator(".match-pair").first.click()
        await expect(page.locator(".compact-scorecard-progress")).to_have_text("Thru 3")
        print("Home → leaderboard → scorecard agree")
        for match in data["matches"]:
            match["points"] = dict(holes={str(n): 1 for n in range(1, 19)}, front9=1, back9=1, total=1)
        await page.goto(origin)
        await expect(page.locator("#round-phase")).to_have_text("Final")
        await expect(page.locator("#round-score")).to_have_text(f"Red {len(data['matches'])*3} – 0 Blue")
        await page.goto(origin + "history.html")
        await expect(page.locator(".record-card")).to_have_count(8)
        await page.click(".record-card--link")
        await expect(page.locator("#recap")).to_contain_text("Brock")
        assert not errors, errors
        print("Final → 8 historical seasons → 2026 recap")
        page = await browser.new_page(viewport={"width": 390, "height": 844}, service_workers="block")
        page.set_default_timeout(4000)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("dialog", lambda dialog: dialog.accept())
        await page.route("**/*", serve)
        await page.goto(origin + "admin.html")
        await page.fill("#login-user", "admin")
        await page.fill("#login-pass", "fixture")
        await page.click("#login-form button")
        await expect(page.locator("#stat-complete")).to_have_text("3")
        await page.click("#tab-btn-setup")
        await page.select_option("#es-size", "8")
        await page.click("#save-btn")
        await expect(page.locator("#es-status")).to_contain_text("saved")
        await page.click("#tab-btn-draft")
        await expect(page.locator("#admin-draft-status")).to_contain_text("Need 4")
        await page.click("#tab-btn-setup")
        await page.select_option("#es-size", "6")
        await page.click("#save-btn")
        await expect(page.locator("#es-status")).to_contain_text("saved")
        await page.click("#tab-btn-scores")
        await page.click("#match-0 .match-header")
        await page.click("#match-0 .nine-switch button:last-child")
        await expect(page.locator('#match-0 .hole-row[data-hole="10"]')).to_be_visible()
        await page.click("#match-0 .nine-switch button:first-child")
        await page.click('#match-0 .hole-btn-p1[data-hole="1"]')
        await page.click("#save-btn")
        await expect(page.locator("#save-reminder")).to_be_hidden()
        assert data["matches"][0]["points"]["holes"]["1"] is None
        await page.click("#archive-btn")
        await expect(page.locator("#admin-toast")).to_contain_text("archived")
        await page.goto(origin + "history.html")
        await expect(page.locator(".record-card")).to_have_count(9)
        await expect(page.locator(".record-card").first).to_contain_text("9–0")
        await page.goto(origin)
        await expect(page.locator("#champ-banner")).to_contain_text("2027 Champions")
        assert not errors, errors
        print("Admin setup 6 → 8 → 6, score correction → save → archive → new champions")
        for size in [6, 8]:
            data["meta"]["format"]["playersPerTeam"] = size
            data["players"] = {}
            for i in range(size):
                for team in ("green", "red"):
                    key = f"{team}{i}"
                    data["players"][key] = dict(name=key, team=team if i == 0 else None,
                                                captain=i == 0, rank=i+1, pops=i)
            data["matches"] = [dict(id=i+1, playerIds=[None, None], partnerIds=[None, None],
                                    points={"holes": {}, "front9": None, "back9": None, "total": None})
                               for i in range(size//2)]
            page = await browser.new_page(viewport={"width": 360, "height": 760}, service_workers="block")
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.set_default_timeout(4000)
            await page.route("**/*", serve)
            await page.goto(origin + "admin.html")
            await page.fill("#login-user", "admin")
            await page.fill("#login-pass", "fixture")
            await page.click("#login-form button")
            for i in range(1, size):
                await page.get_by_label(f"Assign green{i} to Red").click()
                await page.get_by_label(f"Assign red{i} to Blue").click()
            assert await page.locator("#save-btn").evaluate("el => el.getBoundingClientRect().top < 760")
            await page.click("#to-pairs")
            slots = page.locator(".pair-box select")
            await slots.first.select_option("green2")
            await page.click("#fill")
            await page.click("#undo-fill")
            assert await slots.first.input_value() == "green2"
            assert await slots.nth(1).input_value() == ""
            await page.click("#fill")
            selected = await slots.evaluate_all("els => els.map(el => el.value)")
            assert selected[0] == "green2" and set(selected) == set(data["players"])
            await page.click("#next-task")
            await page.click("#save-btn")
            await expect(page.locator("#save-btn")).to_have_text("Saved ✓")
            assert data["matches"][0]["playerIds"][0] == "green2"
            assert not errors, errors
            print(f"{size}v{size} draft → manual pick → fill → undo → refill → save")
        await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
