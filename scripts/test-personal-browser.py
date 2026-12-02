"""Personal-plan navigation and store handoff checks; no purchases or accounts."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright, expect

OUTPUT = Path(__file__).resolve().parents[1] / '.test-output'
OUTPUT.mkdir(exist_ok=True)
BASE = os.environ.get('AVELLO_BROWSER_TEST_URL', 'http://127.0.0.1:4173')
with sync_playwright() as p:
    browser = p.chromium.launch(channel='msedge', headless=True)
    context = browser.new_context(viewport={'width': 1440, 'height': 1050})
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    config = {'storeLinks': {'apple': None, 'google': None}}
    page.route('**/api/business?action=config', lambda route: route.fulfill(json=config))
    page.goto(BASE + '/')
    page.locator('.site-nav').get_by_role('link', name='For personal use').click()
    expect(page).to_have_title('Speakira for personal use — Free and premium plans')
    expect(page.locator('.personal-plan')).to_have_count(4)
    expect(page.locator('.personal-price').nth(1)).to_contain_text('$5.99')
    page.get_by_label('Yearly', exact=True).check()
    expect(page.locator('.personal-price').nth(1)).to_contain_text('$49.99')
    expect(page.locator('.personal-allowance').nth(1)).to_have_text('60 minutes / month')
    page.get_by_role('button', name='Choose Plus', exact=True).click()
    expect(page.get_by_role('dialog')).to_be_visible()
    expect(page.get_by_role('button', name='Apple App Store Coming soon')).to_be_disabled()
    expect(page.get_by_role('button', name='Google Play Coming soon')).to_be_disabled()
    expect(page.locator('#store-description')).to_contain_text('billed yearly')
    page.keyboard.press('Escape')
    expect(page.get_by_role('button', name='Choose Plus', exact=True)).to_be_focused()
    page.get_by_role('button', name='Start with Free').click()
    expect(page.locator('#store-heading')).to_have_text('Get Speakira Free.')
    page.get_by_role('button', name='Close device selection').click()
    page.screenshot(path=str(OUTPUT / 'personal-desktop.png'), full_page=True)
    page.set_viewport_size({'width': 390, 'height': 844})
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    image = page.locator('.personal-intro img')
    assert image.evaluate('(img)=>img.complete && img.naturalWidth > 0')
    page.screenshot(path=str(OUTPUT / 'personal-mobile.png'), full_page=True)
    # Future configuration accepts specific official listings, including both stores.
    config['storeLinks'] = {'apple': 'https://apps.apple.com/us/app/example/id123456789', 'google': 'https://play.google.com/store/apps/details?id=com.example.avello'}
    page.reload()
    page.get_by_role('button', name='Choose Pro', exact=True).click()
    expect(page.locator('#personal-store-options a')).to_have_count(2)
    expect(page.locator('#personal-store-options a').nth(0)).to_have_attribute('href', config['storeLinks']['apple'])
    expect(page.locator('#personal-store-options a').nth(1)).to_have_attribute('href', config['storeLinks']['google'])
    # Invalid hosts, generic listings and unavailable config cannot become links.
    config['storeLinks'] = {'apple': 'https://apps.apple.com.attacker.test/id123', 'google': 'https://play.google.com/store/apps/details'}
    page.reload()
    page.get_by_role('button', name='Choose Max', exact=True).click()
    expect(page.locator('#personal-store-options a')).to_have_count(0)
    expect(page.locator('#personal-store-options button:disabled')).to_have_count(2)
    page.unroute('**/api/business?action=config')
    page.route('**/api/business?action=config', lambda route: route.fulfill(status=503, json={'error': 'Unavailable'}))
    page.goto(BASE + '/personal.html?plan=plus')
    expect(page.get_by_role('dialog')).to_be_visible()
    expect(page.locator('#personal-store-options button:disabled')).to_have_count(2)
    assert not errors, errors
    browser.close()
    print('PASS: landing navigation, four catalogue plans, yearly pricing, monthly allowances, device chooser, keyboard focus, mobile layout, image loading, official listing links, invalid URL rejection and unavailable configuration fallback. Store URLs were test fixtures; no store was opened.')
