import {app} from '../src/app.js'
import {chromium} from 'playwright-core'
import {randomUUID,randomBytes} from 'node:crypto'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {createAccount} from '../src/services/accounts.js'
import {closeEngine} from '../src/services/engine.js'
import {verifiedFixture} from './verified-fixture.js'
import {TOTP} from 'otpauth'
delete process.env.DATABASE_URL
delete process.env.APP_ORIGIN
process.env.PARKING_DATA_DIR='memory://'
process.env.PARKVOLT_MFA_KEY=randomBytes(32).toString('hex')
const server=app.listen(0,'127.0.0.1')
await once(server,'listening')
const url='http://127.0.0.1:'+server.address().port
const browser=await chromium.launch(process.env.BROWSER_PATH?{executablePath:process.env.BROWSER_PATH}:{channel:'msedge'})
try{
for(const role of ['CUSTOMER','ADMIN']){
 const admin=role==='ADMIN',email=role.toLowerCase()+'@example.test',password=randomUUID()
 await createAccount({name:'ParkVolt tester',email,password},role)
 await verifiedFixture()
 const page=await browser.newPage()
 page.setDefaultTimeout(10000)
 const button=name=>page.getByRole('button',{name,exact:true})
 async function login(){
 await page.goto(url+(admin?'/#/admin/login':'/#/login'))
 await page.getByLabel('Email',{exact:true}).fill(email)
 await page.getByLabel('Password',{exact:true}).fill(password)
 await button('Sign in').click()
 }
 await login()
 await page.locator('.app').waitFor()
 await page.locator('summary[aria-label=Profile]').click()
 await page.getByText('Security and sessions',{exact:true}).click()
 await page.getByText('Active sessions').waitFor()
 await page.evaluate(()=>document.fonts.ready)
 for(const theme of ['light','dark']){
 if(await page.locator('html').getAttribute('data-theme')!==theme)await button('Switch theme').click()
 for(const width of [320,360,375,390,414,430,768,820,1024,1280,1366,1440,1920,2560]){
 await page.setViewportSize({width,height:900})
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&[...document.querySelectorAll('input')].every(i=>i.labels.length)),role+' '+width)
 if(width===390||width===1440)await page.screenshot({path:'frontend/screenshots/security/'+role+'-'+width+'-'+theme+'.png',fullPage:true,animations:'disabled'})
 }
 }
 if(admin){
 await button('Set up authenticator').click()
 const secret=await page.locator('code').innerText()
 await page.getByLabel('Six-digit code').fill(new TOTP({secret}).generate())
 await button('Enable MFA').click()
 await button('I saved my codes').waitFor()
 const recovery=await page.locator('code').first().innerText()
 await button('I saved my codes').click()
 await page.context().clearCookies()
 await page.goto('about:blank')
 await login()
 await page.getByLabel('Verification code').fill(recovery)
 await button('Verify and sign in').click()
 await page.locator('.app').waitFor()
 }
 await page.close()
 console.log('PASS',role,'security desktop, mobile, keyboard labels and themes')
}
}finally{await browser.close();server.close();await closeEngine()}