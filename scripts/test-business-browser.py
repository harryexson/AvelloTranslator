"""Isolated real-browser UI tests. All account/provider HTTP responses are fixtures.
These tests do not prove hosted Supabase, billing or OpenAI integration is live.
Run against the local server with the webapp-testing with_server.py helper.
"""
import base64
import json
import subprocess
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / '.test-output'
OUTPUT.mkdir(exist_ok=True)
ffmpeg = ROOT / 'node_modules' / 'ffmpeg-static' / 'ffmpeg.exe'
tone = subprocess.run([str(ffmpeg), '-nostdin', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '0.2', '-f', 'mp3', 'pipe:1'], capture_output=True, check=True).stdout
spoken = base64.b64encode(tone).decode()
accounts = [{"account": {"id": "11111111-1111-4111-8111-111111111111", "name": "Hotel reception", "kind": "business"}, "role": "staff", "canInterpret": True, "speechEnabled": True, "subscription": {"active": True}}, {"account": {"id": "22222222-2222-4222-8222-222222222222", "name": "Restaurant counter", "kind": "business"}, "role": "staff", "canInterpret": True, "speechEnabled": True, "subscription": {"active": True}}]
turns = []
quota_blocked = False

def respond(route, value, status=200):
    route.fulfill(status=status, content_type='application/json', body=json.dumps(value))

def business(route):
    action = parse_qs(urlparse(route.request.url).query).get('action', [''])[0]
    if action == 'config':
        respond(route, {"configured": True, "storeLinks": {"apple": None, "google": None}})
    elif action == 'identity':
        respond(route, {"user": {"id": "33333333-3333-4333-8333-333333333333", "email": "staff@example.test"}})
    else:
        respond(route, {"error": "Unexpected legacy endpoint: " + action}, 400)

def billing(route):
    action = parse_qs(urlparse(route.request.url).query).get('action', [''])[0]
    if action == 'accounts':
        respond(route, {"accounts": accounts})
    elif action == 'interpret':
        payload = route.request.post_data_json
        turns.append(payload)
        if quota_blocked:
            respond(route, {"error": "Monthly interpretation allowance reached."}, 402)
        else:
            respond(route, {"id": payload['requestId'], "original": payload.get('text', 'Hello from the microphone'), "translation": "Hola, ¿cómo puedo ayudarte?", "source": "en", "target": "es", "audio": spoken, "audioError": None})
    else:
        respond(route, {"error": "Unexpected billing endpoint: " + action}, 400)

with sync_playwright() as p:
    browser = p.chromium.launch(channel='msedge', headless=True, args=['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'])
    context = browser.new_context(viewport={"width": 1366, "height": 900}, permissions=['microphone'])
    context.add_init_script("window.__avelloAudioPlayed=0; const originalPlay=HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play=function(){return originalPlay.call(this).then(()=>{window.__avelloAudioPlayed++;});};")
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.route('**/api/business?**', business)
    page.route('**/api/billing?**', billing)
    page.goto('http://127.0.0.1:4173/business.html')
    page.wait_for_load_state('networkidle')
    expect(page.locator('#frontdesk-view')).to_be_visible()
    print('Rendered controls:', json.dumps(page.get_by_role('button').all_text_contents(), ensure_ascii=True))
    page.screenshot(path=str(OUTPUT / 'business-desktop.png'), full_page=True)
    page.locator('#typed-phrase').fill('Can I order soup?')
    page.locator('#desk-text-form button').click()
    expect(page.locator('#visitor-translation')).to_contain_text('Hola')
    assert turns[-1]['account'] == accounts[0]['account']['id']
    page.wait_for_function('window.__avelloAudioPlayed > 0')
    expect(page.locator('[data-replay="visitor"]')).to_be_enabled()
    page.locator('#new-visitor').click()
    expect(page.locator('#visitor-translation')).to_have_text('Listos para conversar.')
    expect(page.locator('#download-desk-transcript')).to_be_disabled()
    page.locator('#business-account-selector').select_option(accounts[1]['account']['id'])
    expect(page.locator('#workspace-title')).to_have_text('Restaurant counter')
    page.locator('[data-record="staff"]').click()
    expect(page.locator('[data-record="staff"]')).to_have_text('Finish speaking')
    page.wait_for_timeout(800)  # Deliberately capture a short fake-device recording.
    page.locator('[data-record="staff"]').click()
    expect(page.locator('#visitor-translation')).to_contain_text('Hola')
    assert turns[-1]['account'] == accounts[1]['account']['id']
    assert len(turns[-1].get('audio', '')) > 500
    assert turns[-1]['mime'].startswith('audio/')
    quota_blocked = True
    page.locator('#typed-phrase').fill('Another question')
    page.locator('#desk-text-form button').click()
    expect(page.locator('#frontdesk-view')).to_be_hidden()
    expect(page.locator('#subscription-view')).to_be_visible()
    expect(page.locator('#workspace-message')).to_contain_text('allowance')
    accounts[1]['role'] = 'viewer'
    accounts[1]['canInterpret'] = False
    page.locator('#refresh-subscription').click()
    expect(page.locator('#workspace-message')).to_contain_text('viewer')
    expect(page.locator('#frontdesk-view')).to_be_hidden()
    page.set_viewport_size({"width": 820, "height": 1180})
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')
    page.screenshot(path=str(OUTPUT / 'business-tablet.png'), full_page=True)
    page.goto('http://127.0.0.1:4173/')
    page.wait_for_load_state('networkidle')
    for asset in ['speakira-original-hero.jpg', 'speakira-campus-shared-phone.jpg', 'speakira-airport-help.jpg', 'speakira-restaurant-order.jpg']:
        image = page.locator(f'img[src="assets/{asset}"]')
        image.scroll_into_view_if_needed()
        expect(image).to_be_visible()
        page.wait_for_function('(src) => [...document.images].find(i=>i.getAttribute("src")===src)?.naturalWidth > 0', arg='assets/' + asset)
    assert not errors, errors
    browser.close()
print('PASS: typed and microphone turns, real browser audio playback, organization selection, visitor cleanup, quota recovery, viewer denial, tablet width, image preservation. Provider/account responses were mocked.')
