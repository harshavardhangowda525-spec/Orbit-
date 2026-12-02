# Growth & ease: phone alerts, staff "My day", counter QR kit, invite a friend, Google setup, welcome guides.
def add(k):
  # --- phone alerts (titles; the body is the Feed sentence)
  k('push.booking.title','New booking · {{business}}','नई बुकिंग · {{business}}','ಹೊಸ ಬುಕಿಂಗ್ · {{business}}')
  k('push.payment.title','Money received · {{business}}','पैसे मिले · {{business}}','ಹಣ ಬಂದಿದೆ · {{business}}')
  k('push.needs_you.title','Needs you · {{business}}','आपकी ज़रूरत · {{business}}','ನಿಮ್ಮ ಅಗತ್ಯವಿದೆ · {{business}}')
  k('push.morning.title','Your day · {{business}}','आपका दिन · {{business}}','ನಿಮ್ಮ ದಿನ · {{business}}')
  k('push.test.title','Alerts are on','अलर्ट चालू हैं','ಎಚ್ಚರಿಕೆಗಳು ಆನ್ ಆಗಿವೆ')
  k('push.test.body','This is how Orbit will tell you about bookings, money and anything that needs you.','Orbit इसी तरह बुकिंग, पैसे और ज़रूरी बातें बताएगा।','Orbit ಹೀಗೆಯೇ ಬುಕಿಂಗ್, ಹಣ ಮತ್ತು ಮುಖ್ಯ ವಿಷಯಗಳನ್ನು ತಿಳಿಸುತ್ತದೆ.')
  # --- team & My day
  k('team.invite.message','Hi {{name}}, join {{business}} on Orbit to see your bookings for the day and take payments. Open this link: {{link}}','नमस्ते {{name}}, Orbit पर {{business}} से जुड़ें, अपनी दिन की बुकिंग देखें और पेमेंट लें। यह लिंक खोलें: {{link}}','ನಮಸ್ಕಾರ {{name}}, Orbit ನಲ್ಲಿ {{business}} ಗೆ ಸೇರಿ, ನಿಮ್ಮ ದಿನದ ಬುಕಿಂಗ್ ನೋಡಿ ಮತ್ತು ಪಾವತಿ ಪಡೆಯಿರಿ. ಈ ಲಿಂಕ್ ತೆರೆಯಿರಿ: {{link}}')
  k('notify.team.joined','{{name}} joined your team on Orbit','{{name}} Orbit पर आपकी टीम में जुड़ गए','{{name}} Orbit ನಲ್ಲಿ ನಿಮ್ಮ ತಂಡಕ್ಕೆ ಸೇರಿದರು')
  k('feed.orbit.counter_payment','{{staff}} took {{amount}} {{mode}} from {{customer}}','{{staff}} ने {{customer}} से {{amount}} {{mode}} लिए','{{staff}} {{customer}} ಅವರಿಂದ {{amount}} {{mode}} ಪಡೆದರು')
  # --- invite a friend
  k('growth.refer.message','I run my {{type}} on Orbit. It answers customers, takes bookings and keeps my books. Try it free with my link and we both get {{days}} days of Plus: {{link}}','मैं अपना {{type}} Orbit पर चलाता/चलाती हूँ। यह ग्राहकों को जवाब देता है, बुकिंग लेता है और हिसाब रखता है। मेरे लिंक से मुफ़्त आज़माएँ, हम दोनों को {{days}} दिन Plus मिलेगा: {{link}}','ನಾನು ನನ್ನ {{type}} ಅನ್ನು Orbit ನಲ್ಲಿ ನಡೆಸುತ್ತೇನೆ. ಇದು ಗ್ರಾಹಕರಿಗೆ ಉತ್ತರಿಸುತ್ತದೆ, ಬುಕಿಂಗ್ ತೆಗೆದುಕೊಳ್ಳುತ್ತದೆ, ಲೆಕ್ಕ ಇಡುತ್ತದೆ. ನನ್ನ ಲಿಂಕ್‌ನಿಂದ ಉಚಿತವಾಗಿ ಪ್ರಯತ್ನಿಸಿ, ನಮಗಿಬ್ಬರಿಗೂ {{days}} ದಿನ Plus: {{link}}')
  k('feed.orbit.referral_plus','You and {{business}} got {{days}} days of Plus free','आपको और {{business}} को {{days}} दिन Plus मुफ़्त मिला','ನಿಮಗೆ ಮತ್ತು {{business}} ಗೆ {{days}} ದಿನ Plus ಉಚಿತ')
  k('feed.orbit.referral_credit','{{business}} joined through you: a month of Plus is in your Orbit wallet','{{business}} आपके ज़रिए जुड़े: एक महीने का Plus आपके Orbit वॉलेट में','{{business}} ನಿಮ್ಮ ಮೂಲಕ ಸೇರಿದರು: ಒಂದು ತಿಂಗಳ Plus ನಿಮ್ಮ Orbit ವಾಲೆಟ್‌ನಲ್ಲಿ')
  k('notify.referral.plus','{{business}} took their first booking. You both get {{days}} days of Plus.','{{business}} ने पहली बुकिंग ली। आप दोनों को {{days}} दिन Plus मिला।','{{business}} ಮೊದಲ ಬುಕಿಂಗ್ ಪಡೆದರು. ನಿಮಗಿಬ್ಬರಿಗೂ {{days}} ದಿನ Plus.')
  k('notify.referral.credit','{{business}} took their first booking. A month of Plus is now credit in your Orbit wallet.','{{business}} ने पहली बुकिंग ली। एक महीने का Plus अब आपके Orbit वॉलेट में क्रेडिट है।','{{business}} ಮೊದಲ ಬುಕಿಂಗ್ ಪಡೆದರು. ಒಂದು ತಿಂಗಳ Plus ಈಗ ನಿಮ್ಮ Orbit ವಾಲೆಟ್‌ನಲ್ಲಿ ಕ್ರೆಡಿಟ್.')

def add_ui(k):
  K = k
  # nav
  K('nav.grow','Grow','बढ़ाएँ','ಬೆಳೆಸಿ'); K('nav.team','Team','टीम','ತಂಡ'); K('nav.alerts','Alerts','अलर्ट','ಎಚ್ಚರಿಕೆಗಳು'); K('nav.learn','Learn Orbit','Orbit सीखें','Orbit ಕಲಿಯಿರಿ'); K('nav.learn_wl','Guides','गाइड','ಮಾರ್ಗದರ್ಶಿಗಳು')
  K('common.save','Save','सहेजें','ಉಳಿಸಿ')
  # phone alerts
  K('alerts.title','Alerts on your phone','आपके फ़ोन पर अलर्ट','ನಿಮ್ಮ ಫೋನ್‌ನಲ್ಲಿ ಎಚ್ಚರಿಕೆಗಳು')
  K('alerts.sub','Know the moment a booking or payment comes in, or something needs you. Quiet at night.','बुकिंग, पेमेंट या कोई ज़रूरी बात आते ही जानें। रात में शांत।','ಬುಕಿಂಗ್, ಪಾವತಿ ಅಥವಾ ಮುಖ್ಯ ವಿಷಯ ಬಂದ ತಕ್ಷಣ ತಿಳಿಯಿರಿ. ರಾತ್ರಿ ಶಾಂತ.')
  K('alerts.turn_on','Turn on alerts','अलर्ट चालू करें','ಎಚ್ಚರಿಕೆಗಳನ್ನು ಆನ್ ಮಾಡಿ'); K('alerts.turn_on_short','Turn on','चालू करें','ಆನ್ ಮಾಡಿ')
  K('alerts.turn_off','Turn off on this phone','इस फ़ोन पर बंद करें','ಈ ಫೋನ್‌ನಲ್ಲಿ ಆಫ್ ಮಾಡಿ')
  K('alerts.on_here','On for this phone','इस फ़ोन पर चालू','ಈ ಫೋನ್‌ಗೆ ಆನ್'); K('alerts.test','Send a test','टेस्ट भेजें','ಪರೀಕ್ಷೆ ಕಳುಹಿಸಿ')
  K('alerts.test_sent','Sent to {{count}} device(s).','{{count}} डिवाइस पर भेजा।','{{count}} ಸಾಧನಕ್ಕೆ ಕಳುಹಿಸಲಾಗಿದೆ.')
  K('alerts.denied','Alerts are blocked for Orbit in this browser. Allow notifications in the browser settings, then come back.','इस ब्राउज़र में Orbit के अलर्ट बंद हैं। ब्राउज़र सेटिंग में नोटिफ़िकेशन की अनुमति दें, फिर लौटें।','ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ Orbit ಎಚ್ಚರಿಕೆಗಳು ನಿರ್ಬಂಧಿತ. ಬ್ರೌಸರ್ ಸೆಟ್ಟಿಂಗ್‌ನಲ್ಲಿ ಅನುಮತಿಸಿ, ನಂತರ ಹಿಂತಿರುಗಿ.')
  K('alerts.unsupported','This browser can’t show phone alerts. Try Chrome on Android, or add Orbit to your iPhone home screen.','यह ब्राउज़र अलर्ट नहीं दिखा सकता। Android पर Chrome आज़माएँ, या iPhone होम स्क्रीन पर Orbit जोड़ें।','ಈ ಬ್ರೌಸರ್ ಎಚ್ಚರಿಕೆ ತೋರಿಸಲಾರದು. Android ನಲ್ಲಿ Chrome ಬಳಸಿ, ಅಥವಾ iPhone ಹೋಮ್ ಸ್ಕ್ರೀನ್‌ಗೆ Orbit ಸೇರಿಸಿ.')
  K('alerts.ios_hint','On iPhone: add Orbit to your home screen first.','iPhone पर: पहले Orbit को होम स्क्रीन पर जोड़ें।','iPhone ನಲ್ಲಿ: ಮೊದಲು Orbit ಅನ್ನು ಹೋಮ್ ಸ್ಕ್ರೀನ್‌ಗೆ ಸೇರಿಸಿ.')
  K('alerts.ios_steps','On iPhone: tap Share, then “Add to Home Screen”. Open Orbit from there and turn alerts on.','iPhone पर: Share दबाएँ, फिर “Add to Home Screen”। वहाँ से Orbit खोलें और अलर्ट चालू करें।','iPhone ನಲ್ಲಿ: Share ಒತ್ತಿ, ನಂತರ “Add to Home Screen”. ಅಲ್ಲಿಂದ Orbit ತೆರೆದು ಎಚ್ಚರಿಕೆ ಆನ್ ಮಾಡಿ.')
  K('alerts.how','How','कैसे','ಹೇಗೆ'); K('alerts.not_now','Not now','अभी नहीं','ಈಗ ಬೇಡ')
  K('alerts.prompt.title','Never miss a booking or a rupee','कोई बुकिंग या पैसा न चूकें','ಯಾವುದೇ ಬುಕಿಂಗ್ ಅಥವಾ ಹಣ ತಪ್ಪಿಸಿಕೊಳ್ಳಬೇಡಿ')
  K('alerts.prompt.sub','Get alerts on this phone, quiet at night.','इस फ़ोन पर अलर्ट पाएँ, रात में शांत।','ಈ ಫೋನ್‌ನಲ್ಲಿ ಎಚ್ಚರಿಕೆ ಪಡೆಯಿರಿ, ರಾತ್ರಿ ಶಾಂತ.')
  K('alerts.what','What to tell me about','किस बारे में बताएँ','ಯಾವುದರ ಬಗ್ಗೆ ತಿಳಿಸಬೇಕು')
  for kk,(e,h,n) in {'bookings':('New bookings','नई बुकिंग','ಹೊಸ ಬುಕಿಂಗ್'),'payments':('Money received','पैसे मिले','ಹಣ ಬಂದಿದೆ'),'needsYou':('Things that need me','जिनमें मेरी ज़रूरत है','ನನ್ನ ಅಗತ್ಯವಿರುವವು'),'morning':('Morning and evening summary','सुबह और शाम का सार','ಬೆಳಿಗ್ಗೆ ಮತ್ತು ಸಂಜೆ ಸಾರಾಂಶ')}.items():
    K(f'alerts.kind.{kk}',e,h,n)
  K('alerts.quiet','Quiet hours','शांत समय','ಶಾಂತ ಸಮಯ'); K('alerts.quiet_from','Quiet from','शांत समय शुरू','ಶಾಂತ ಸಮಯ ಆರಂಭ'); K('alerts.quiet_to','Quiet until','शांत समय तक','ಶಾಂತ ಸಮಯ ವರೆಗೆ')
  K('alerts.devices','Alerts go to {{count}} phone(s) or computer(s) of yours.','अलर्ट आपके {{count}} फ़ोन/कंप्यूटर पर जाते हैं।','ಎಚ್ಚರಿಕೆಗಳು ನಿಮ್ಮ {{count}} ಫೋನ್/ಕಂಪ್ಯೂಟರ್‌ಗೆ ಹೋಗುತ್ತವೆ.')
  K('alerts.install.title','Add Orbit to your home screen','Orbit को होम स्क्रीन पर जोड़ें','Orbit ಅನ್ನು ಹೋಮ್ ಸ್ಕ್ರೀನ್‌ಗೆ ಸೇರಿಸಿ')
  K('alerts.install.sub','Opens like an app and works on weak signal.','ऐप की तरह खुलता है, कमज़ोर नेटवर्क पर भी चलता है।','ಆಪ್‌ನಂತೆ ತೆರೆಯುತ್ತದೆ, ದುರ್ಬಲ ಸಿಗ್ನಲ್‌ನಲ್ಲೂ ಕೆಲಸ ಮಾಡುತ್ತದೆ.')
  K('alerts.install.manual','In your browser menu, choose “Add to Home screen” (iPhone: Share → Add to Home Screen).','ब्राउज़र मेन्यू में “Add to Home screen” चुनें (iPhone: Share → Add to Home Screen)।','ಬ್ರೌಸರ್ ಮೆನುವಿನಲ್ಲಿ “Add to Home screen” ಆಯ್ಕೆಮಾಡಿ (iPhone: Share → Add to Home Screen).')
  K('alerts.install.add','Add','जोड़ें','ಸೇರಿಸಿ')
  # team
  K('team.title','Your team','आपकी टीम','ನಿಮ್ಮ ತಂಡ')
  K('team.sub','Each person gets their own “My day”: their bookings, and taking payment at the counter. No totals, no profit.','हर व्यक्ति को अपना “My day” मिलता है: उनकी बुकिंग और काउंटर पर पेमेंट लेना। कोई टोटल या मुनाफ़ा नहीं।','ಪ್ರತಿಯೊಬ್ಬರಿಗೂ ಅವರ “My day”: ಅವರ ಬುಕಿಂಗ್ ಮತ್ತು ಕೌಂಟರ್‌ನಲ್ಲಿ ಪಾವತಿ. ಒಟ್ಟು ಮೊತ್ತ ಅಥವಾ ಲಾಭ ಇಲ್ಲ.')
  K('team.who','Who are you inviting?','किसे बुला रहे हैं?','ಯಾರನ್ನು ಆಹ್ವಾನಿಸುತ್ತಿದ್ದೀರಿ?'); K('team.someone_else','Someone else','कोई और','ಬೇರೆ ಯಾರೋ'); K('team.role','Role','भूमिका','ಪಾತ್ರ')
  for r,(e,h,n) in {'staff':('Staff','स्टाफ़','ಸಿಬ್ಬಂದಿ'),'manager':('Manager','मैनेजर','ಮ್ಯಾನೇಜರ್'),'owner':('Owner','मालिक','ಮಾಲೀಕರು')}.items():
    K(f'team.role.{r}',e,h,n)
  K('team.role.staff.desc','Sees their own bookings and takes payment. Can’t see your totals.','अपनी बुकिंग देखते हैं और पेमेंट लेते हैं। आपके टोटल नहीं देख सकते।','ತಮ್ಮ ಬುಕಿಂಗ್ ನೋಡುತ್ತಾರೆ, ಪಾವತಿ ಪಡೆಯುತ್ತಾರೆ. ನಿಮ್ಮ ಒಟ್ಟು ನೋಡಲಾರರು.')
  K('team.role.manager.desc','Runs the shop with you: bookings, customers, money and the Crew.','आपके साथ दुकान चलाते हैं: बुकिंग, ग्राहक, पैसे और Crew।','ನಿಮ್ಮೊಂದಿಗೆ ಅಂಗಡಿ ನಡೆಸುತ್ತಾರೆ: ಬುಕಿಂಗ್, ಗ್ರಾಹಕರು, ಹಣ ಮತ್ತು Crew.')
  K('team.make_link','Make an invite link','इनवाइट लिंक बनाएँ','ಆಹ್ವಾನ ಲಿಂಕ್ ಮಾಡಿ'); K('team.link_ready','The link is ready. It works once, for 7 days.','लिंक तैयार है। यह एक बार, 7 दिन तक चलेगा।','ಲಿಂಕ್ ಸಿದ್ಧ. ಇದು ಒಮ್ಮೆ, 7 ದಿನ ಕೆಲಸ ಮಾಡುತ್ತದೆ.')
  K('team.send_whatsapp','Send on WhatsApp','WhatsApp पर भेजें','WhatsApp ನಲ್ಲಿ ಕಳುಹಿಸಿ'); K('team.link','Invite link','इनवाइट लिंक','ಆಹ್ವಾನ ಲಿಂಕ್'); K('team.copy','Copy','कॉपी','ನಕಲಿಸಿ'); K('team.copied','Copied','कॉपी हुआ','ನಕಲಿಸಲಾಗಿದೆ')
  K('team.another','Invite someone else','किसी और को बुलाएँ','ಬೇರೆಯವರನ್ನು ಆಹ್ವಾನಿಸಿ'); K('team.members','On the team','टीम में','ತಂಡದಲ್ಲಿ'); K('team.waiting','Invited, not joined yet','बुलाया, अभी जुड़े नहीं','ಆಹ್ವಾನಿಸಲಾಗಿದೆ, ಇನ್ನೂ ಸೇರಿಲ್ಲ')
  K('team.someone','Someone','कोई','ಯಾರೋ'); K('team.not_joined','not joined yet','अभी जुड़े नहीं','ಇನ್ನೂ ಸೇರಿಲ್ಲ'); K('team.cancel_invite','Cancel','रद्द करें','ರದ್ದುಮಾಡಿ'); K('team.remove','Remove','हटाएँ','ತೆಗೆದುಹಾಕಿ')
  K('team.remove_confirm','Remove {{name}} from the team? They lose access straight away.','{{name}} को टीम से हटाएँ? उनकी पहुँच तुरंत बंद होगी।','{{name}} ಅವರನ್ನು ತಂಡದಿಂದ ತೆಗೆಯುವುದೇ? ತಕ್ಷಣ ಪ್ರವೇಶ ಹೋಗುತ್ತದೆ.')
  # My day
  K('day.hi','Hi {{name}}','नमस्ते {{name}}','ನಮಸ್ಕಾರ {{name}}'); K('day.collected','You collected','आपने लिए','ನೀವು ಪಡೆದದ್ದು')
  K('day.progress','{{done}} of {{total}} done','{{total}} में से {{done}} हुए','{{total}} ರಲ್ಲಿ {{done}} ಆಯಿತು'); K('day.in_chair','IN THE CHAIR','अभी चल रहा है','ಈಗ ನಡೆಯುತ್ತಿದೆ')
  K('day.up_next','UP NEXT · {{time}}','अगला · {{time}}','ಮುಂದಿನದು · {{time}}'); K('day.walk_in','Walk-in','वॉक-इन','ವಾಕ್-ಇನ್'); K('day.first_visit','First visit','पहली बार','ಮೊದಲ ಭೇಟಿ')
  K('day.confirmed','Confirmed','पक्का','ಖಚಿತ'); K('day.late','{{minutes}} min late','{{minutes}} मिनट देर','{{minutes}} ನಿಮಿಷ ತಡ')
  K('day.arrived','They’re here','आ गए','ಬಂದಿದ್ದಾರೆ'); K('day.no_show','Didn’t come','नहीं आए','ಬರಲಿಲ್ಲ'); K('day.done','Done','हो गया','ಮುಗಿಯಿತು')
  K('day.done_collect','Done · collect {{amount}}','हो गया · {{amount}} लें','ಮುಗಿಯಿತು · {{amount}} ಪಡೆಯಿರಿ'); K('day.later','Later today','आज बाद में','ಇಂದು ನಂತರ')
  K('day.all_done','All done for today','आज का काम पूरा','ಇಂದಿನ ಕೆಲಸ ಮುಗಿಯಿತು'); K('day.all_done_sub','Great work. The owner can see it all.','शाबाश। मालिक सब देख सकते हैं।','ಒಳ್ಳೆಯ ಕೆಲಸ. ಮಾಲೀಕರು ಎಲ್ಲವನ್ನೂ ನೋಡಬಹುದು.')
  K('day.nothing','No bookings with you today','आज आपकी कोई बुकिंग नहीं','ಇಂದು ನಿಮ್ಮೊಂದಿಗೆ ಬುಕಿಂಗ್ ಇಲ್ಲ'); K('day.nothing_sub','New ones show up here the moment they’re booked.','नई बुकिंग होते ही यहाँ दिखेगी।','ಹೊಸವು ಬುಕ್ ಆದ ತಕ್ಷಣ ಇಲ್ಲಿ ಕಾಣುತ್ತವೆ.')
  K('day.not_linked','You see everyone’s bookings. Ask the owner to link you to your name in Details to see only yours.','आप सबकी बुकिंग देख रहे हैं। सिर्फ़ अपनी देखने के लिए मालिक से कहें कि आपको आपके नाम से जोड़ें।','ನೀವು ಎಲ್ಲರ ಬುಕಿಂಗ್ ನೋಡುತ್ತಿದ್ದೀರಿ. ನಿಮ್ಮದನ್ನು ಮಾತ್ರ ನೋಡಲು ಮಾಲೀಕರಿಗೆ ನಿಮ್ಮ ಹೆಸರಿಗೆ ಜೋಡಿಸಲು ಹೇಳಿ.')
  K('day.collect_title','Collect payment','पेमेंट लें','ಪಾವತಿ ಪಡೆಯಿರಿ'); K('day.scan_any_upi','Ask {{name}} to scan with any UPI app','{{name}} से कोई भी UPI ऐप से स्कैन करवाएँ','{{name}} ಅವರಿಗೆ ಯಾವುದೇ UPI ಆಪ್‌ನಿಂದ ಸ್ಕ್ಯಾನ್ ಮಾಡಲು ಹೇಳಿ')
  K('day.upi_qr','UPI QR code','UPI QR कोड','UPI QR ಕೋಡ್'); K('day.got_it','Got it · next customer','मिल गया · अगला ग्राहक','ಸಿಕ್ಕಿತು · ಮುಂದಿನ ಗ್ರಾಹಕ')
  K('day.paid_cash','Paid in cash','नकद मिला','ನಗದು ಪಾವತಿ'); K('day.pay_later','Pay later','बाद में','ನಂತರ ಪಾವತಿ')
  K('day.no_upi','The shop’s UPI ID isn’t added yet, so there’s no QR. Take cash, or ask the owner to add it in Grow.','दुकान की UPI ID अभी नहीं जोड़ी, इसलिए QR नहीं है। नकद लें, या मालिक से Grow में जोड़ने को कहें।','ಅಂಗಡಿಯ UPI ID ಇನ್ನೂ ಸೇರಿಸಿಲ್ಲ, QR ಇಲ್ಲ. ನಗದು ಪಡೆಯಿರಿ, ಅಥವಾ ಮಾಲೀಕರಿಗೆ Grow ನಲ್ಲಿ ಸೇರಿಸಲು ಹೇಳಿ.')
  # join
  K('join.title','Join {{business}} on Orbit','Orbit पर {{business}} से जुड़ें','Orbit ನಲ್ಲಿ {{business}} ಗೆ ಸೇರಿ')
  K('join.by','{{name}} invited you as {{role}}.','{{name}} ने आपको {{role}} के रूप में बुलाया।','{{name}} ನಿಮ್ಮನ್ನು {{role}} ಆಗಿ ಆಹ್ವಾನಿಸಿದ್ದಾರೆ.')
  K('join.accept','Join the team','टीम से जुड़ें','ತಂಡಕ್ಕೆ ಸೇರಿ'); K('join.signin','Sign in to join','जुड़ने के लिए साइन इन करें','ಸೇರಲು ಸೈನ್ ಇನ್ ಮಾಡಿ')
  K('join.expired','This link has expired or was already used. Ask for a new one.','यह लिंक पुराना हो गया या इस्तेमाल हो चुका। नया माँगें।','ಈ ಲಿಂಕ್ ಅವಧಿ ಮೀರಿದೆ ಅಥವಾ ಬಳಸಲಾಗಿದೆ. ಹೊಸದನ್ನು ಕೇಳಿ.')
  # grow: refer
  K('grow.refer.title','Give a month,','एक महीना दें,','ಒಂದು ತಿಂಗಳು ಕೊಡಿ,'); K('grow.refer.title2','get a month','एक महीना पाएँ','ಒಂದು ತಿಂಗಳು ಪಡೆಯಿರಿ')
  K('grow.refer.sub','Invite another shop owner. When they take their first booking on Orbit, you both get {{days}} days of Plus free.','किसी और दुकान मालिक को बुलाएँ। Orbit पर उनकी पहली बुकिंग होते ही आप दोनों को {{days}} दिन Plus मुफ़्त।','ಇನ್ನೊಬ್ಬ ಅಂಗಡಿ ಮಾಲೀಕರನ್ನು ಆಹ್ವಾನಿಸಿ. Orbit ನಲ್ಲಿ ಅವರ ಮೊದಲ ಬುಕಿಂಗ್ ಆದಾಗ ನಿಮಗಿಬ್ಬರಿಗೂ {{days}} ದಿನ Plus ಉಚಿತ.')
  K('grow.refer.opened','opened','खोला','ತೆರೆದರು'); K('grow.refer.signed','signed up','जुड़े','ಸೇರಿದರು'); K('grow.refer.months','months earned','महीने मिले','ತಿಂಗಳು ಗಳಿಸಿದ್ದು')
  K('grow.refer.whatsapp','Invite on WhatsApp','WhatsApp पर बुलाएँ','WhatsApp ನಲ್ಲಿ ಆಹ್ವಾನಿಸಿ'); K('grow.refer.link','Your invite link','आपका इनवाइट लिंक','ನಿಮ್ಮ ಆಹ್ವಾನ ಲಿಂಕ್')
  K('grow.refer.rewarded','First booking taken · {{days}} days of Plus each','पहली बुकिंग हुई · दोनों को {{days}} दिन Plus','ಮೊದಲ ಬುಕಿಂಗ್ ಆಯಿತು · ಇಬ್ಬರಿಗೂ {{days}} ದಿನ Plus')
  K('grow.refer.waiting_booking','Live · waiting for their first booking','लाइव · पहली बुकिंग का इंतज़ार','ಲೈವ್ · ಮೊದಲ ಬುಕಿಂಗ್‌ಗಾಗಿ ಕಾಯುತ್ತಿದೆ'); K('grow.refer.setting_up','Setting up','सेटअप चल रहा है','ಸೆಟಪ್ ಆಗುತ್ತಿದೆ')
  K('grow.refer.fine','Counts when they take a real booking or payment, not just a sign-up. If you already pay for a plan, your month comes as Orbit wallet credit.','सिर्फ़ साइन-अप नहीं, असली बुकिंग या पेमेंट पर गिना जाता है। अगर आप पहले से प्लान लेते हैं, तो आपका महीना Orbit वॉलेट क्रेडिट में आता है।','ಕೇವಲ ಸೈನ್-ಅಪ್ ಅಲ್ಲ, ನಿಜವಾದ ಬುಕಿಂಗ್ ಅಥವಾ ಪಾವತಿಗೆ ಎಣಿಕೆ. ನೀವು ಈಗಾಗಲೇ ಪ್ಲಾನ್ ಪಾವತಿಸುತ್ತಿದ್ದರೆ, ನಿಮ್ಮ ತಿಂಗಳು Orbit ವಾಲೆಟ್ ಕ್ರೆಡಿಟ್ ಆಗಿ ಬರುತ್ತದೆ.')
  # grow: QR kit
  K('grow.qr.title','Counter QR','काउंटर QR','ಕೌಂಟರ್ QR'); K('grow.qr.sub','One scan: book, pay by UPI, review on Google, chat on WhatsApp.','एक स्कैन: बुक करें, UPI से पेमेंट, Google पर रिव्यू, WhatsApp पर चैट।','ಒಂದು ಸ್ಕ್ಯಾನ್: ಬುಕ್, UPI ಪಾವತಿ, Google ವಿಮರ್ಶೆ, WhatsApp ಚಾಟ್.')
  K('grow.qr.code','QR code for your shop','आपकी दुकान का QR कोड','ನಿಮ್ಮ ಅಂಗಡಿಯ QR ಕೋಡ್'); K('grow.qr.caption','Scan to book · pay · review','स्कैन करें: बुक · पेमेंट · रिव्यू','ಸ್ಕ್ಯಾನ್: ಬುಕ್ · ಪಾವತಿ · ವಿಮರ್ಶೆ')
  K('grow.qr.check.upi','UPI ID for payments','पेमेंट के लिए UPI ID','ಪಾವತಿಗೆ UPI ID'); K('grow.qr.check.review','Google review link','Google रिव्यू लिंक','Google ವಿಮರ್ಶೆ ಲಿಂಕ್'); K('grow.qr.check.chat','WhatsApp number for chat','चैट के लिए WhatsApp नंबर','ಚಾಟ್‌ಗೆ WhatsApp ಸಂಖ್ಯೆ')
  K('grow.qr.add','Add','जोड़ें','ಸೇರಿಸಿ'); K('grow.qr.upi_label','Your shop’s UPI ID','दुकान की UPI ID','ಅಂಗಡಿಯ UPI ID')
  K('grow.qr.upi_help','Money goes straight to this UPI ID. Orbit never holds it.','पैसा सीधे इस UPI ID में जाता है। Orbit कभी नहीं रखता।','ಹಣ ನೇರವಾಗಿ ಈ UPI ID ಗೆ ಹೋಗುತ್ತದೆ. Orbit ಇಟ್ಟುಕೊಳ್ಳುವುದಿಲ್ಲ.')
  K('grow.qr.upi_saved','Saved. Customers and staff can now pay to this UPI ID.','सहेजा। ग्राहक और स्टाफ़ अब इस UPI ID पर पेमेंट कर सकते हैं।','ಉಳಿಸಲಾಗಿದೆ. ಗ್ರಾಹಕರು ಮತ್ತು ಸಿಬ್ಬಂದಿ ಈಗ ಈ UPI ID ಗೆ ಪಾವತಿಸಬಹುದು.')
  K('grow.qr.print_as','Print it as','इस तरह छापें','ಹೀಗೆ ಮುದ್ರಿಸಿ')
  for f,(e,h,n) in {'stand':('Table stand (A5)','टेबल स्टैंड (A5)','ಟೇಬಲ್ ಸ್ಟ್ಯಾಂಡ್ (A5)'),'sticker':('Door sticker','दरवाज़े का स्टिकर','ಬಾಗಿಲ ಸ್ಟಿಕ್ಕರ್'),'footer':('Bill strip','बिल पट्टी','ಬಿಲ್ ಪಟ್ಟಿ')}.items():
    K(f'grow.qr.format.{f}',e,h,n)
  K('grow.qr.print','Print or save PDF','प्रिंट या PDF','ಮುದ್ರಿಸಿ ಅಥವಾ PDF'); K('grow.qr.preview','See what customers see','ग्राहक क्या देखते हैं','ಗ್ರಾಹಕರು ಏನು ನೋಡುತ್ತಾರೆ')
  K('grow.qr.print_sub','Point your phone camera here','अपने फ़ोन का कैमरा यहाँ करें','ನಿಮ್ಮ ಫೋನ್ ಕ್ಯಾಮೆರಾ ಇಲ್ಲಿ ತೋರಿಸಿ')
  # public scan page
  K('scan.open_until','Open now · till {{time}}','अभी खुला · {{time}} तक','ಈಗ ತೆರೆದಿದೆ · {{time}} ವರೆಗೆ'); K('scan.closed_now','Closed right now','अभी बंद है','ಈಗ ಮುಚ್ಚಿದೆ')
  K('scan.book','Book','बुक करें','ಬುಕ್ ಮಾಡಿ'); K('scan.next_free','Next free: {{time}}','अगला खाली: {{time}}','ಮುಂದಿನ ಖಾಲಿ: {{time}}'); K('scan.see_times','See free times','खाली समय देखें','ಖಾಲಿ ಸಮಯ ನೋಡಿ')
  K('scan.pay','Pay','पेमेंट','ಪಾವತಿ'); K('scan.pay_sub','UPI in one tap','एक टैप में UPI','ಒಂದು ಟ್ಯಾಪ್‌ನಲ್ಲಿ UPI'); K('scan.pay_counter','Pay at the counter','काउंटर पर पेमेंट','ಕೌಂಟರ್‌ನಲ್ಲಿ ಪಾವತಿ')
  K('scan.review','Review us','रिव्यू दें','ವಿಮರ್ಶೆ ನೀಡಿ'); K('scan.review_sub','On Google, 30 seconds','Google पर, 30 सेकंड','Google ನಲ್ಲಿ, 30 ಸೆಕೆಂಡ್')
  K('scan.chat','Chat','चैट','ಚಾಟ್'); K('scan.chat_sub','Replies in seconds','सेकंडों में जवाब','ಸೆಕೆಂಡುಗಳಲ್ಲಿ ಉತ್ತರ')
  K('scan.rating','{{count}} happy customers on Google','Google पर {{count}} खुश ग्राहक','Google ನಲ್ಲಿ {{count}} ಸಂತೃಪ್ತ ಗ್ರಾಹಕರು')
  K('scan.how_much','How much are you paying?','कितना पेमेंट कर रहे हैं?','ಎಷ್ಟು ಪಾವತಿಸುತ್ತಿದ್ದೀರಿ?'); K('scan.pay_now','Pay with UPI','UPI से पेमेंट करें','UPI ಮೂಲಕ ಪಾವತಿಸಿ')
  K('scan.upi_open','Your UPI app should open. If not, scan this QR or tap below.','आपका UPI ऐप खुलना चाहिए। नहीं खुला तो यह QR स्कैन करें या नीचे दबाएँ।','ನಿಮ್ಮ UPI ಆಪ್ ತೆರೆಯಬೇಕು. ಇಲ್ಲದಿದ್ದರೆ ಈ QR ಸ್ಕ್ಯಾನ್ ಮಾಡಿ ಅಥವಾ ಕೆಳಗೆ ಒತ್ತಿ.')
  K('scan.open_upi','Open UPI app','UPI ऐप खोलें','UPI ಆಪ್ ತೆರೆಯಿರಿ'); K('scan.powered','Powered by Orbit','Orbit द्वारा','Orbit ನಿಂದ')
  K('scan.pay_online','Pay online','ऑनलाइन भुगतान करें','ಆನ್‌ಲೈನ್ ಪಾವತಿಸಿ')
  K('scan.paid_title','Payment received','भुगतान मिल गया','ಪಾವತಿ ಬಂದಿದೆ')
  K('scan.paid_sub','Thank you! Your payment to {{business}} is confirmed.','धन्यवाद! {{business}} को आपका भुगतान पक्का हो गया।','ಧನ್ಯವಾದ! {{business}} ಗೆ ನಿಮ್ಮ ಪಾವತಿ ದೃಢಪಟ್ಟಿದೆ.')
  K('plan.upgraded','Welcome to {{plan}}! Your plan is active now.','{{plan}} में स्वागत है! आपका प्लान अब चालू है।','{{plan}} ಗೆ ಸ್ವಾಗತ! ನಿಮ್ಮ ಪ್ಲಾನ್ ಈಗ ಸಕ್ರಿಯವಾಗಿದೆ.')
  K('plan.cancelled_checkout','Payment cancelled — your plan has not changed.','भुगतान रद्द — आपका प्लान नहीं बदला।','ಪಾವತಿ ರದ್ದಾಗಿದೆ — ನಿಮ್ಮ ಪ್ಲಾನ್ ಬದಲಾಗಿಲ್ಲ.')
  K('feed.orbit.qr_payment','Counter QR payment of {{amount}} received online','काउंटर QR से {{amount}} का ऑनलाइन भुगतान मिला','ಕೌಂಟರ್ QR ಮೂಲಕ {{amount}} ಆನ್‌ಲೈನ್ ಪಾವತಿ ಬಂದಿದೆ')
  # referral landing
  K('ref.title','{{business}} invited you to Orbit','{{business}} ने आपको Orbit पर बुलाया','{{business}} ನಿಮ್ಮನ್ನು Orbit ಗೆ ಆಹ್ವಾನಿಸಿದ್ದಾರೆ')
  K('ref.sub','Orbit answers your customers, takes bookings and keeps your books. Start free: when you take your first booking, you get {{days}} days of Plus.','Orbit आपके ग्राहकों को जवाब देता है, बुकिंग लेता है और हिसाब रखता है। मुफ़्त शुरू करें: पहली बुकिंग पर {{days}} दिन Plus।','Orbit ನಿಮ್ಮ ಗ್ರಾಹಕರಿಗೆ ಉತ್ತರಿಸುತ್ತದೆ, ಬುಕಿಂಗ್ ಪಡೆಯುತ್ತದೆ, ಲೆಕ್ಕ ಇಡುತ್ತದೆ. ಉಚಿತವಾಗಿ ಆರಂಭಿಸಿ: ಮೊದಲ ಬುಕಿಂಗ್‌ನಲ್ಲಿ {{days}} ದಿನ Plus.')
  K('ref.start','Start free','मुफ़्त शुरू करें','ಉಚಿತವಾಗಿ ಆರಂಭಿಸಿ')
  # onboarding google
  K('ob.google.title','Find your business on Google','Google पर अपना व्यवसाय ढूँढें','Google ನಲ್ಲಿ ನಿಮ್ಮ ವ್ಯವಹಾರ ಹುಡುಕಿ'); K('ob.google.sub','We’ll fill in the rest.','बाकी हम भर देंगे।','ಉಳಿದದ್ದನ್ನು ನಾವು ತುಂಬುತ್ತೇವೆ.')
  K('ob.google.placeholder','Business name and area, or a Google Maps link','व्यवसाय का नाम और इलाका, या Google Maps लिंक','ವ್ಯವಹಾರದ ಹೆಸರು ಮತ್ತು ಪ್ರದೇಶ, ಅಥವಾ Google Maps ಲಿಂಕ್')
  K('ob.google.find','Find my business','मेरा व्यवसाय ढूँढें','ನನ್ನ ವ್ಯವಹಾರ ಹುಡುಕಿ'); K('ob.google.none','Nothing found. Try the name with your area, or type your details.','कुछ नहीं मिला। इलाके के साथ नाम आज़माएँ, या खुद भरें।','ಏನೂ ಸಿಗಲಿಲ್ಲ. ಪ್ರದೇಶದೊಂದಿಗೆ ಹೆಸರು ಪ್ರಯತ್ನಿಸಿ, ಅಥವಾ ವಿವರ ಟೈಪ್ ಮಾಡಿ.')
  K('ob.google.type_instead','Not on Google? Type them instead','Google पर नहीं? खुद लिखें','Google ನಲ್ಲಿ ಇಲ್ಲವೇ? ಟೈಪ್ ಮಾಡಿ'); K('ob.google.filling','Filling in for you…','आपके लिए भर रहे हैं…','ನಿಮಗಾಗಿ ತುಂಬುತ್ತಿದ್ದೇವೆ…')
  K('ob.google.hours_found','Opening hours','खुलने का समय','ತೆರೆಯುವ ಸಮಯ'); K('ob.google.review_link','Your Google review link (for Nudge)','आपका Google रिव्यू लिंक (Nudge के लिए)','ನಿಮ್ಮ Google ವಿಮರ್ಶೆ ಲಿಂಕ್ (Nudge ಗಾಗಿ)')
  K('ob.google.reviews','{{count}} reviews','{{count}} रिव्यू','{{count}} ವಿಮರ್ಶೆಗಳು'); K('ob.google.looks_right','Looks right','सही है','ಸರಿಯಾಗಿದೆ'); K('ob.google.not_mine','Not my business','यह मेरा नहीं','ಇದು ನನ್ನದಲ್ಲ')
  # welcome
  K('welcome.hi','WELCOME, {{name}}','स्वागत है, {{name}}','ಸ್ವಾಗತ, {{name}}'); K('welcome.hi_plain','WELCOME','स्वागत है','ಸ್ವಾಗತ')
  K('welcome.title','Meet your Crew in 30 seconds','30 सेकंड में अपने Crew से मिलें','30 ಸೆಕೆಂಡ್‌ನಲ್ಲಿ ನಿಮ್ಮ Crew ಭೇಟಿ ಮಾಡಿ')
  K('welcome.play','Play the 30-second welcome video','30 सेकंड का वीडियो चलाएँ','30 ಸೆಕೆಂಡ್ ವೀಡಿಯೊ ಪ್ಲೇ ಮಾಡಿ'); K('welcome.video_title','How Orbit runs your shop','Orbit आपकी दुकान कैसे चलाता है','Orbit ನಿಮ್ಮ ಅಂಗಡಿ ಹೇಗೆ ನಡೆಸುತ್ತದೆ'); K('welcome.video_title_wl','How your Crew runs your shop','आपका Crew दुकान कैसे चलाता है','ನಿಮ್ಮ Crew ಅಂಗಡಿ ಹೇಗೆ ನಡೆಸುತ್ತದೆ')
  K('welcome.close_video','Close','बंद करें','ಮುಚ್ಚಿ'); K('welcome.tour','Show me around · 5 steps','मुझे घुमाएँ · 5 कदम','ನನಗೆ ತೋರಿಸಿ · 5 ಹಂತ'); K('welcome.skip','Skip, I’ll explore','छोड़ें, मैं खुद देखूँगा','ಬಿಡಿ, ನಾನೇ ನೋಡುತ್ತೇನೆ')
  K('welcome.chip.aria','Aria answers','Aria जवाब देती है','Aria ಉತ್ತರಿಸುತ್ತಾಳೆ'); K('welcome.chip.nudge','Nudge reminds','Nudge याद दिलाता है','Nudge ನೆನಪಿಸುತ್ತದೆ'); K('welcome.chip.khata','Khata counts','Khata हिसाब रखता है','Khata ಲೆಕ್ಕ ಇಡುತ್ತದೆ')
  K('welcome.scene1','Customers message all day. Bookings, prices, “are you open?”','ग्राहक दिन भर मैसेज करते हैं। बुकिंग, दाम, “खुला है?”','ಗ್ರಾಹಕರು ದಿನವಿಡೀ ಸಂದೇಶ ಕಳುಹಿಸುತ್ತಾರೆ. ಬುಕಿಂಗ್, ಬೆಲೆ, “ತೆರೆದಿದೆಯೇ?”')
  K('welcome.scene2','Your Crew answers, books and reminds them. Day and night.','आपका Crew जवाब देता है, बुक करता है, याद दिलाता है। दिन-रात।','ನಿಮ್ಮ Crew ಉತ್ತರಿಸುತ್ತದೆ, ಬುಕ್ ಮಾಡುತ್ತದೆ, ನೆನಪಿಸುತ್ತದೆ. ಹಗಲು-ರಾತ್ರಿ.')
  K('welcome.scene3','You check one number, and you know your day.','आप एक नंबर देखते हैं, और दिन समझ आता है।','ನೀವು ಒಂದು ಸಂಖ್ಯೆ ನೋಡುತ್ತೀರಿ, ದಿನ ತಿಳಿಯುತ್ತದೆ.')
  # tour
  K('tour.next','Next','आगे','ಮುಂದೆ'); K('tour.skip','Skip','छोड़ें','ಬಿಡಿ'); K('tour.finish','Finish','पूरा','ಮುಗಿಸಿ'); K('tour.got_it','Got it','समझ गया','ಅರ್ಥವಾಯಿತು')
  K('tour.step','Step {{n}} of {{total}}','{{total}} में से {{n}}','{{total}} ರಲ್ಲಿ {{n}}')
  for kk,(te,th,tn,be,bh,bn) in {
    'pulse':('Your Pulse','आपका Pulse','ನಿಮ್ಮ Pulse','One number for how today is going. Tap it to see why.','आज कैसा चल रहा है, एक नंबर में। क्यों, देखने के लिए दबाएँ।','ಇಂದು ಹೇಗಿದೆ ಎಂಬುದಕ್ಕೆ ಒಂದು ಸಂಖ್ಯೆ. ಏಕೆ ಎಂದು ನೋಡಲು ಒತ್ತಿ.'),
    'crew':('Your Crew','आपका Crew','ನಿಮ್ಮ Crew','Your AI helpers. Aria answers customers, Nudge sends reminders, Khata keeps the books. Tap any of them.','आपके AI सहायक। Aria ग्राहकों को जवाब देती है, Nudge याद दिलाता है, Khata हिसाब रखता है। किसी पर भी दबाएँ।','ನಿಮ್ಮ AI ಸಹಾಯಕರು. Aria ಗ್ರಾಹಕರಿಗೆ ಉತ್ತರಿಸುತ್ತಾಳೆ, Nudge ನೆನಪಿಸುತ್ತದೆ, Khata ಲೆಕ್ಕ ಇಡುತ್ತದೆ. ಯಾವುದನ್ನಾದರೂ ಒತ್ತಿ.'),
    'needs':('Needs you','आपकी ज़रूरत','ನಿಮ್ಮ ಅಗತ್ಯ','Only things that need your decision land here. One tap and it’s done.','सिर्फ़ वही आता है जिसमें आपका फ़ैसला चाहिए। एक टैप में हो गया।','ನಿಮ್ಮ ನಿರ್ಧಾರ ಬೇಕಾದದ್ದು ಮಾತ್ರ ಇಲ್ಲಿ ಬರುತ್ತದೆ. ಒಂದು ಟ್ಯಾಪ್‌ನಲ್ಲಿ ಮುಗಿಯಿತು.'),
    'ask':('Ask Orbit','Orbit से पूछें','Orbit ಕೇಳಿ','Type or speak anything: “today’s money”, “closed on Tuesday”, “message Rohit”.','कुछ भी लिखें या बोलें: “आज के पैसे”, “मंगलवार को बंद”, “रोहित को मैसेज”।','ಏನಾದರೂ ಟೈಪ್ ಮಾಡಿ ಅಥವಾ ಹೇಳಿ: “ಇಂದಿನ ಹಣ”, “ಮಂಗಳವಾರ ಮುಚ್ಚಿದೆ”, “ರೋಹಿತ್‌ಗೆ ಸಂದೇಶ”.'),
    'money':('Money','पैसे','ಹಣ','Earnings, bills and profit for the month. Snap a bill and Khata files it.','महीने की कमाई, बिल और मुनाफ़ा। बिल की फ़ोटो लें, Khata रख लेगा।','ತಿಂಗಳ ಗಳಿಕೆ, ಬಿಲ್ ಮತ್ತು ಲಾಭ. ಬಿಲ್ ಫೋಟೋ ತೆಗೆಯಿರಿ, Khata ಇಡುತ್ತದೆ.'),
  }.items():
    K(f'tour.{kk}.title',te,th,tn); K(f'tour.{kk}.body',be,bh,bn)
  K('tour.done.title','You’re ready, {{name}}','आप तैयार हैं, {{name}}','ನೀವು ಸಿದ್ಧ, {{name}}')
  K('tour.done.body','Your Crew is already working. Replay this tour any time from Learn Orbit.','आपका Crew काम पर है। यह टूर कभी भी Orbit सीखें में फिर देखें।','ನಿಮ್ಮ Crew ಈಗಾಗಲೇ ಕೆಲಸ ಮಾಡುತ್ತಿದೆ. ಈ ಪ್ರವಾಸವನ್ನು Orbit ಕಲಿಯಿರಿ ನಲ್ಲಿ ಮತ್ತೆ ನೋಡಿ.')
  K('tour.done.cta','Go to my Bridge','मेरे Bridge पर चलें','ನನ್ನ Bridge ಗೆ ಹೋಗಿ')
  # learn
  K('learn.title','Learn Orbit','Orbit सीखें','Orbit ಕಲಿಯಿರಿ'); K('learn.sub','Each guide is under a minute and shows you right on the screen.','हर गाइड एक मिनट से कम है और स्क्रीन पर ही दिखाती है।','ಪ್ರತಿ ಮಾರ್ಗದರ್ಶಿ ಒಂದು ನಿಮಿಷಕ್ಕಿಂತ ಕಡಿಮೆ, ಪರದೆಯಲ್ಲೇ ತೋರಿಸುತ್ತದೆ.')
  K('learn.progress','{{done}} of {{total}} guides done','{{total}} में से {{done}} गाइड पूरी','{{total}} ರಲ್ಲಿ {{done}} ಮಾರ್ಗದರ್ಶಿ ಮುಗಿದಿದೆ')
  K('learn.video','Watch the video','वीडियो देखें','ವೀಡಿಯೊ ನೋಡಿ'); K('learn.video_len','30 seconds','30 सेकंड','30 ಸೆಕೆಂಡ್'); K('learn.tour','Replay the tour','टूर फिर देखें','ಪ್ರವಾಸ ಮತ್ತೆ ನೋಡಿ'); K('learn.tour_len','5 steps','5 कदम','5 ಹಂತ')
  K('learn.show_me','Show me','दिखाएँ','ತೋರಿಸಿ'); K('learn.done','Done','हो गया','ಮುಗಿದಿದೆ')
  G = {
    'reply':(('How Aria answers customers','Aria ग्राहकों को कैसे जवाब देती है','Aria ಗ್ರಾಹಕರಿಗೆ ಹೇಗೆ ಉತ್ತರಿಸುತ್ತಾಳೆ'),('Chat, WhatsApp, Instagram · 40 sec','चैट, WhatsApp, Instagram · 40 सेकंड','ಚಾಟ್, WhatsApp, Instagram · 40 ಸೆ'),('This is your Crew. Aria replies to customers on every channel; tap her to see what she said and change how she talks.','यह आपका Crew है। Aria हर चैनल पर जवाब देती है; उसने क्या कहा देखने और अंदाज़ बदलने के लिए दबाएँ।','ಇದು ನಿಮ್ಮ Crew. Aria ಎಲ್ಲಾ ಚಾನೆಲ್‌ನಲ್ಲಿ ಉತ್ತರಿಸುತ್ತಾಳೆ; ಅವಳು ಏನು ಹೇಳಿದಳು ನೋಡಲು ಒತ್ತಿ.')),
    'book':(('Take your first booking','अपनी पहली बुकिंग लें','ನಿಮ್ಮ ಮೊದಲ ಬುಕಿಂಗ್ ಪಡೆಯಿರಿ'),('Share your link · 45 sec','अपना लिंक शेयर करें · 45 सेकंड','ನಿಮ್ಮ ಲಿಂಕ್ ಹಂಚಿ · 45 ಸೆ'),('These are your services. Customers book them from your page; share its link on WhatsApp and Instagram.','ये आपकी सेवाएँ हैं। ग्राहक आपके पेज से बुक करते हैं; उसका लिंक WhatsApp और Instagram पर शेयर करें।','ಇವು ನಿಮ್ಮ ಸೇವೆಗಳು. ಗ್ರಾಹಕರು ನಿಮ್ಮ ಪುಟದಿಂದ ಬುಕ್ ಮಾಡುತ್ತಾರೆ; ಲಿಂಕ್ ಅನ್ನು WhatsApp, Instagram ನಲ್ಲಿ ಹಂಚಿ.')),
    'bill':(('Snap a bill into Khata','Khata में बिल की फ़ोटो','Khata ಗೆ ಬಿಲ್ ಫೋಟೋ'),('Your books, done · 30 sec','आपका हिसाब तैयार · 30 सेकंड','ನಿಮ್ಮ ಲೆಕ್ಕ ಸಿದ್ಧ · 30 ಸೆ'),('Tap here, take a photo of any bill, and Khata reads it and files it in this month’s books.','यहाँ दबाएँ, किसी भी बिल की फ़ोटो लें, Khata पढ़कर इस महीने के हिसाब में रख देगा।','ಇಲ್ಲಿ ಒತ್ತಿ, ಯಾವುದೇ ಬಿಲ್ ಫೋಟೋ ತೆಗೆಯಿರಿ, Khata ಓದಿ ಈ ತಿಂಗಳ ಲೆಕ್ಕದಲ್ಲಿ ಇಡುತ್ತದೆ.')),
    'teach':(('Teach Orbit a change','Orbit को बदलाव सिखाएँ','Orbit ಗೆ ಬದಲಾವಣೆ ಕಲಿಸಿ'),('“Closed on Tuesday” · 30 sec','“मंगलवार को बंद” · 30 सेकंड','“ಮಂಗಳವಾರ ಮುಚ್ಚಿದೆ” · 30 ಸೆ'),('Say what changed in your own words. Orbit shows you exactly what will change before saving.','अपने शब्दों में बताएँ क्या बदला। सहेजने से पहले Orbit ठीक-ठीक दिखाता है।','ಏನು ಬದಲಾಯಿತು ನಿಮ್ಮ ಮಾತಿನಲ್ಲಿ ಹೇಳಿ. ಉಳಿಸುವ ಮೊದಲು Orbit ನಿಖರವಾಗಿ ತೋರಿಸುತ್ತದೆ.')),
    'undo':(('Undo and “Why?”','Undo और “क्यों?”','Undo ಮತ್ತು “ಏಕೆ?”'),('Stay in control · 35 sec','नियंत्रण आपके हाथ · 35 सेकंड','ನಿಯಂತ್ರಣ ನಿಮ್ಮಲ್ಲಿ · 35 ಸೆ'),('Everything your Crew did is here. Tap “Why?” on any line to see the reasons, and Undo if you don’t agree.','आपके Crew ने जो किया, सब यहाँ है। कारण देखने के लिए “क्यों?” दबाएँ, सहमत न हों तो Undo करें।','ನಿಮ್ಮ Crew ಮಾಡಿದ್ದೆಲ್ಲ ಇಲ್ಲಿದೆ. ಕಾರಣ ನೋಡಲು “ಏಕೆ?” ಒತ್ತಿ, ಒಪ್ಪದಿದ್ದರೆ Undo ಮಾಡಿ.')),
    'team':(('Add your staff','अपना स्टाफ़ जोड़ें','ನಿಮ್ಮ ಸಿಬ್ಬಂದಿ ಸೇರಿಸಿ'),('Their own “My day” · 40 sec','उनका अपना “My day” · 40 सेकंड','ಅವರ “My day” · 40 ಸೆ'),('Make a link and send it on WhatsApp. Each person sees only their bookings and takes payment at the counter.','लिंक बनाकर WhatsApp पर भेजें। हर व्यक्ति सिर्फ़ अपनी बुकिंग देखता है और काउंटर पर पेमेंट लेता है।','ಲಿಂಕ್ ಮಾಡಿ WhatsApp ನಲ್ಲಿ ಕಳುಹಿಸಿ. ಪ್ರತಿಯೊಬ್ಬರೂ ತಮ್ಮ ಬುಕಿಂಗ್ ಮಾತ್ರ ನೋಡುತ್ತಾರೆ, ಕೌಂಟರ್‌ನಲ್ಲಿ ಪಾವತಿ ಪಡೆಯುತ್ತಾರೆ.')),
    'alerts':(('Turn on phone alerts','फ़ोन अलर्ट चालू करें','ಫೋನ್ ಎಚ್ಚರಿಕೆ ಆನ್ ಮಾಡಿ'),('Bookings and money · 20 sec','बुकिंग और पैसे · 20 सेकंड','ಬುಕಿಂಗ್ ಮತ್ತು ಹಣ · 20 ಸೆ'),('Turn alerts on to hear about bookings and payments the moment they happen, never at night.','अलर्ट चालू करें, बुकिंग और पेमेंट तुरंत पता चलेंगे, रात में कभी नहीं।','ಎಚ್ಚರಿಕೆ ಆನ್ ಮಾಡಿ, ಬುಕಿಂಗ್ ಮತ್ತು ಪಾವತಿ ತಕ್ಷಣ ತಿಳಿಯುತ್ತದೆ, ರಾತ್ರಿ ಎಂದೂ ಇಲ್ಲ.')),
    'qr':(('Put a QR on the counter','काउंटर पर QR लगाएँ','ಕೌಂಟರ್‌ನಲ್ಲಿ QR ಇಡಿ'),('Book, pay, review · 30 sec','बुक, पेमेंट, रिव्यू · 30 सेकंड','ಬುಕ್, ಪಾವತಿ, ವಿಮರ್ಶೆ · 30 ಸೆ'),('Add your UPI ID and print this. One scan lets customers book, pay you by UPI and review you on Google.','अपनी UPI ID जोड़कर इसे छापें। एक स्कैन में ग्राहक बुक, UPI पेमेंट और Google रिव्यू कर सकते हैं।','ನಿಮ್ಮ UPI ID ಸೇರಿಸಿ ಮುದ್ರಿಸಿ. ಒಂದು ಸ್ಕ್ಯಾನ್‌ನಲ್ಲಿ ಗ್ರಾಹಕರು ಬುಕ್, UPI ಪಾವತಿ, Google ವಿಮರ್ಶೆ ಮಾಡಬಹುದು.')),
  }
  for kk,(title,sub,tip) in G.items():
    K(f'learn.g.{kk}',*title); K(f'learn.g.{kk}.sub',*sub); K(f'learn.g.{kk}.tip',*tip)
