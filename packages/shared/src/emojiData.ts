/** Curated Unicode emoji set with Discord-like category groups and search keywords. */
export interface EmojiEntry {
  emoji: string;
  name: string;
  keywords: string[];
  group: string;
}

const raw: [string, string, string, string?][] = [
  // Smileys & People
  ['😀', 'grinning', 'smile happy'], ['😃', 'smiley', 'happy joy'], ['😄', 'smile', 'happy joy laugh'], ['😁', 'grin', 'happy teeth'],
  ['😆', 'laughing', 'lol happy haha'], ['😅', 'sweat_smile', 'hot happy'], ['🤣', 'rofl', 'lol rolling laugh'], ['😂', 'joy', 'lol laugh tears'],
  ['🙂', 'slight_smile', 'happy'], ['🙃', 'upside_down', 'silly'], ['😉', 'wink', 'flirt'], ['😊', 'blush', 'happy shy'],
  ['😇', 'innocent', 'angel halo'], ['🥰', 'smiling_face_with_3_hearts', 'love'], ['😍', 'heart_eyes', 'love crush'], ['🤩', 'star_struck', 'excited wow'],
  ['😘', 'kissing_heart', 'love kiss'], ['😗', 'kissing', 'kiss'], ['😚', 'kissing_closed_eyes', 'kiss'], ['😋', 'yum', 'delicious tasty'],
  ['😛', 'stuck_out_tongue', 'tongue'], ['😜', 'stuck_out_tongue_winking_eye', 'silly'], ['🤪', 'zany_face', 'crazy'], ['😝', 'stuck_out_tongue_closed_eyes', 'tongue'],
  ['🤑', 'money_mouth', 'rich'], ['🤗', 'hugging', 'hug'], ['🤭', 'face_with_hand_over_mouth', 'oops'], ['🤫', 'shushing', 'quiet shh'],
  ['🤔', 'thinking', 'hmm'], ['🤐', 'zipper_mouth', 'quiet'], ['🤨', 'raised_eyebrow', 'suspicious'], ['😐', 'neutral_face', 'meh'],
  ['😑', 'expressionless', 'meh'], ['😶', 'no_mouth', 'silent'], ['😏', 'smirk', 'smug'], ['😒', 'unamused', 'meh'],
  ['🙄', 'roll_eyes', 'whatever'], ['😬', 'grimacing', 'awkward'], ['🤥', 'lying', 'liar'], ['😌', 'relieved', 'calm'],
  ['😔', 'pensive', 'sad'], ['😪', 'sleepy', 'tired'], ['🤤', 'drooling', 'hungry'], ['😴', 'sleeping', 'zzz tired'],
  ['😷', 'mask', 'sick'], ['🤒', 'face_with_thermometer', 'sick'], ['🤕', 'face_with_head_bandage', 'hurt'], ['🤢', 'nauseated', 'sick'],
  ['🤮', 'vomiting', 'sick'], ['🤧', 'sneezing', 'sick'], ['🥵', 'hot_face', 'hot'], ['🥶', 'cold_face', 'cold'],
  ['🥴', 'woozy', 'drunk'], ['😵', 'dizzy_face', 'dead'], ['🤯', 'exploding_head', 'mind blown'], ['🤠', 'cowboy', 'yeehaw'],
  ['🥳', 'partying_face', 'party celebrate'], ['😎', 'sunglasses', 'cool'], ['🤓', 'nerd', 'geek'], ['🧐', 'monocle', 'inspect'],
  ['😕', 'confused', 'sad'], ['😟', 'worried', 'nervous'], ['🙁', 'slightly_frowning', 'sad'], ['😮', 'open_mouth', 'wow'],
  ['😯', 'hushed', 'surprised'], ['😲', 'astonished', 'wow'], ['😳', 'flushed', 'embarrassed'], ['🥺', 'pleading', 'please puppy'],
  ['😦', 'frowning', 'sad'], ['😧', 'anguished', 'shock'], ['😨', 'fearful', 'scared'], ['😰', 'cold_sweat', 'nervous'],
  ['😥', 'disappointed_relieved', 'sad'], ['😢', 'cry', 'sad tears'], ['😭', 'sob', 'cry sad'], ['😱', 'scream', 'shock horror'],
  ['😖', 'confounded', 'sad'], ['😣', 'persevere', 'struggle'], ['😞', 'disappointed', 'sad'], ['😓', 'sweat', 'tired'],
  ['😩', 'weary', 'tired'], ['😫', 'tired_face', 'tired'], ['🥱', 'yawning_face', 'bored'], ['😤', 'triumph', 'huff'],
  ['😡', 'rage', 'angry mad'], ['😠', 'angry', 'mad'], ['🤬', 'cursing_face', 'swear'], ['😈', 'smiling_imp', 'devil'],
  ['👿', 'imp', 'devil'], ['💀', 'skull', 'dead'], ['☠️', 'skull_crossbones', 'dead'], ['💩', 'poop', 'shit'],
  ['🤡', 'clown', 'joker'], ['👻', 'ghost', 'boo'], ['👽', 'alien', 'ufo'], ['🤖', 'robot', 'bot'],
  ['😺', 'smiley_cat', 'cat'], ['😸', 'smile_cat', 'cat'], ['😹', 'joy_cat', 'cat'], ['😻', 'heart_eyes_cat', 'cat'],
  ['🙈', 'see_no_evil', 'monkey'], ['🙉', 'hear_no_evil', 'monkey'], ['🙊', 'speak_no_evil', 'monkey'],
  ['👋', 'wave', 'hello hi bye'], ['🤚', 'raised_back_of_hand', 'hand'], ['✋', 'hand', 'stop high five'], ['🖖', 'vulcan_salute', 'spock'],
  ['👌', 'ok_hand', 'ok'], ['🤌', 'pinched_fingers', 'italian'], ['✌️', 'v', 'peace victory'], ['🤞', 'crossed_fingers', 'luck'],
  ['🤟', 'love_you_gesture', 'love'], ['🤘', 'metal', 'rock'], ['🤙', 'call_me_hand', 'shaka'], ['👈', 'point_left', 'left'],
  ['👉', 'point_right', 'right'], ['👆', 'point_up_2', 'up'], ['👇', 'point_down', 'down'], ['☝️', 'point_up', 'up'],
  ['👍', 'thumbsup', '+1 yes approve'], ['👎', 'thumbsdown', '-1 no disapprove'], ['✊', 'fist', 'punch'], ['👊', 'fist_oncoming', 'punch'],
  ['🤛', 'fist_left', 'punch'], ['🤜', 'fist_right', 'punch'], ['👏', 'clap', 'applause'], ['🙌', 'raised_hands', 'hooray'],
  ['👐', 'open_hands', 'hands'], ['🤲', 'palms_up_together', 'hands'], ['🤝', 'handshake', 'deal'], ['🙏', 'pray', 'please thanks'],
  ['✍️', 'writing_hand', 'write'], ['💅', 'nail_care', 'nails'], ['💪', 'muscle', 'strong flex'], ['🦾', 'mechanical_arm', 'robot'],
  ['👀', 'eyes', 'look watch'], ['👁️', 'eye', 'look'], ['🧠', 'brain', 'smart'], ['🫀', 'anatomical_heart', 'heart'],
  ['🦴', 'bone', 'skeleton'], ['👑', 'crown', 'king queen'], ['🎩', 'tophat', 'hat'], ['🎓', 'mortar_board', 'graduation'],
  ['💄', 'lipstick', 'makeup'], ['💍', 'ring', 'wedding'], ['🕶️', 'dark_sunglasses', 'cool'], ['🥽', 'goggles', 'science'],
  ['👕', 'tshirt', 'shirt'], ['👖', 'jeans', 'pants'], ['🧦', 'socks', 'sock'], ['👗', 'dress', 'clothes'],
  ['👻', 'ghost', 'halloween'], ['🎃', 'jack_o_man', 'halloween'], ['🎄', 'christmas_tree', 'xmas'], ['🎁', 'gift', 'present'],
  ['🎉', 'tada', 'party celebrate'], ['🎊', 'confetti_ball', 'party'], ['🎈', 'balloon', 'party'], ['🎂', 'birthday', 'cake'],
  ['🍰', 'cake', 'dessert'], ['🧁', 'cupcake', 'dessert'], ['🍕', 'pizza', 'food'], ['🍔', 'hamburger', 'food'],
  ['🍟', 'fries', 'food'], ['🌭', 'hotdog', 'food'], ['🍿', 'popcorn', 'movie'], ['🍣', 'sushi', 'food'],
  ['🍜', 'ramen', 'noodles food'], ['🍩', 'doughnut', 'donut'], ['🍪', 'cookie', 'dessert'], ['☕', 'coffee', 'drink'], ['🍵', 'tea', 'drink'], ['🧋', 'bubble_tea', 'boba'],
  ['🍺', 'beer', 'drink'], ['🍻', 'beers', 'cheers'], ['🥂', 'clinking_glasses', 'cheers'], ['🍷', 'wine_glass', 'wine'],
  ['🍸', 'cocktail', 'drink'], ['🥤', 'cup_with_straw', 'soda'], ['🍎', 'apple', 'fruit'], ['🍌', 'banana', 'fruit'],
  ['🍓', 'strawberry', 'fruit'], ['🍉', 'watermelon', 'fruit'], ['🍇', 'grapes', 'fruit'], ['🍒', 'cherries', 'fruit'],
  // Animals & Nature
  ['🐶', 'dog', 'puppy pet'], ['🐱', 'cat', 'kitten pet'], ['🐭', 'mouse', 'animal'], ['🐹', 'hamster', 'pet'],
  ['🐰', 'rabbit', 'bunny'], ['🦊', 'fox', 'animal'], ['🐻', 'bear', 'animal'], ['🐼', 'panda', 'animal'],
  ['🐨', 'koala', 'animal'], ['🐯', 'tiger', 'animal'], ['🦁', 'lion', 'animal'], ['🐮', 'cow', 'moo'],
  ['🐷', 'pig', 'oink'], ['🐸', 'frog', 'toad'], ['🐵', 'monkey_face', 'animal'], ['🐔', 'chicken', 'bird'],
  ['🐧', 'penguin', 'bird'], ['🐦', 'bird', 'tweet'], ['🦆', 'duck', 'quack'], ['🦅', 'eagle', 'bird'],
  ['🦉', 'owl', 'bird'], ['🦄', 'unicorn', 'magic'], ['🐝', 'bee', 'buzz'], ['🐛', 'bug', 'insect'],
  ['🦋', 'butterfly', 'insect'], ['🐌', 'snail', 'slow'], ['🐞', 'beetle', 'ladybug'], ['🐢', 'turtle', 'slow'],
  ['🐍', 'snake', 'python'], ['🐙', 'octopus', 'animal'], ['🦑', 'squid', 'animal'], ['🦐', 'shrimp', 'animal'],
  ['🦀', 'crab', 'animal'], ['🐡', 'blowfish', 'fish'], ['🐠', 'tropical_fish', 'fish'], ['🐟', 'fish', 'animal'],
  ['🐬', 'dolphin', 'animal'], ['🐳', 'whale', 'animal'], ['🦈', 'shark', 'animal'], ['🐊', 'crocodile', 'animal'],
  ['🌸', 'cherry_blossom', 'flower'], ['🌹', 'rose', 'flower'], ['🌻', 'sunflower', 'flower'], ['🌵', 'cactus', 'plant'],
  ['🌲', 'evergreen_tree', 'tree'], ['🌳', 'deciduous_tree', 'tree'], ['🍀', 'four_leaf_clover', 'luck'], ['🍁', 'maple_leaf', 'fall'],
  ['🌙', 'crescent_moon', 'night'], ['⭐', 'star', 'favorite'], ['🌟', 'star2', 'glow'], ['✨', 'sparkles', 'shiny'],
  ['☀️', 'sunny', 'sun'], ['⛅', 'partly_sunny', 'cloud'], ['☁️', 'cloud', 'weather'], ['🌧️', 'cloud_rain', 'rain'],
  ['⛈️', 'thunder_cloud_rain', 'storm'], ['❄️', 'snowflake', 'snow cold'], ['🔥', 'fire', 'lit hot'], ['💧', 'droplet', 'water'],
  ['🌊', 'ocean', 'wave'], ['🌈', 'rainbow', 'pride'], ['⚡', 'zap', 'lightning'], ['🌍', 'earth_africa', 'world'],
  // Objects, Symbols, Tech
  ['❤️', 'heart', 'love red'], ['🧡', 'orange_heart', 'love'], ['💛', 'yellow_heart', 'love'], ['💚', 'green_heart', 'love'],
  ['💙', 'blue_heart', 'love'], ['💜', 'purple_heart', 'love'], ['🖤', 'black_heart', 'love'], ['🤍', 'white_heart', 'love'],
  ['🤎', 'brown_heart', 'love'], ['💔', 'broken_heart', 'sad'], ['❣️', 'heavy_heart_exclamation', 'love'], ['💕', 'two_hearts', 'love'],
  ['💖', 'sparkling_heart', 'love'], ['💘', 'cupid', 'love'], ['💯', '100', 'hundred perfect'], ['💢', 'anger', 'angry'],
  ['💥', 'boom', 'collision'], ['💫', 'dizzy', 'star'], ['💦', 'sweat_drops', 'water'], ['💨', 'dash', 'wind'],
  ['🕳️', 'hole', 'black'], ['💣', 'bomb', 'boom'], ['💬', 'speech_balloon', 'chat'], ['💭', 'thought_balloon', 'think'],
  ['💤', 'zzz', 'sleep'], ['👋', 'wave', 'hi'], ['🤝', 'handshake', 'deal'], ['🙏', 'pray', 'thanks'],
  ['✅', 'white_check_mark', 'check done yes'], ['❌', 'x', 'no cross wrong'], ['⭕', 'o', 'circle'], ['❗', 'exclamation', 'important'],
  ['❓', 'question', 'help'], ['⚠️', 'warning', 'caution'], ['🚫', 'no_entry_sign', 'forbidden'], ['💯', 'hundred', '100'],
  ['🔞', 'underage', 'nsfw'], ['📛', 'name_badge', 'no'], ['🔇', 'mute', 'silent'], ['🔈', 'speaker', 'volume'],
  ['🔊', 'loud_sound', 'volume'], ['📢', 'loudspeaker', 'announcement'], ['📣', 'mega', 'announcement'], ['🔔', 'bell', 'notification'],
  ['🔕', 'no_bell', 'mute'], ['🎵', 'musical_note', 'music'], ['🎶', 'notes', 'music'], ['🎤', 'microphone', 'sing voice'],
  ['🎧', 'headphones', 'music audio'], ['🎮', 'video_game', 'game controller'], ['🕹️', 'joystick', 'game'], ['🎲', 'game_die', 'dice'],
  ['🎯', 'dart', 'target bullseye'], ['🏆', 'trophy', 'win'], ['🥇', 'first_place_medal', 'gold win'], ['🥈', 'second_place_medal', 'silver'],
  ['🥉', 'third_place_medal', 'bronze'], ['🏅', 'medal', 'award'], ['⚽', 'soccer', 'football'], ['🏀', 'basketball', 'sport'],
  ['🏈', 'football', 'sport'], ['⚾', 'baseball', 'sport'], ['🎾', 'tennis', 'sport'], ['🏐', 'volleyball', 'sport'],
  ['🎱', '8ball', 'pool'], ['🏓', 'ping_pong', 'table tennis'], ['🥊', 'boxing_glove', 'fight'], ['🚗', 'car', 'red drive'],
  ['🚕', 'taxi', 'car'], ['🚌', 'bus', 'car'], ['🚓', 'police_car', 'cop'], ['🚑', 'ambulance', 'siren'],
  ['🚒', 'fire_engine', 'truck'], ['🚀', 'rocket', 'launch ship'], ['✈️', 'airplane', 'fly'], ['🚁', 'helicopter', 'fly'],
  ['⛵', 'sailboat', 'boat'], ['🚲', 'bike', 'bicycle'], ['🛴', 'kick_scooter', 'scooter'], ['🗿', 'moai', 'stone'],
  ['💻', 'computer', 'laptop code'], ['🖥️', 'desktop_computer', 'pc'], ['⌨️', 'keyboard', 'type'], ['🖱️', 'computer_mouse', 'click'],
  ['📱', 'iphone', 'phone mobile'], ['📞', 'telephone_receiver', 'call'], ['📷', 'camera', 'photo'], ['📹', 'video_camera', 'record'],
  ['🎥', 'movie_camera', 'film'], ['📺', 'tv', 'television'], ['📻', 'radio', 'music'], ['⏰', 'alarm_clock', 'time'],
  ['⏳', 'hourglass_flowing_sand', 'wait'], ['⌛', 'hourglass', 'wait'], ['📅', 'date', 'calendar'], ['📆', 'calendar', 'date'],
  ['📈', 'chart_with_upwards_trend', 'graph up'], ['📉', 'chart_with_downwards_trend', 'graph down'], ['📊', 'bar_chart', 'stats'],
  ['📌', 'pushpin', 'pin'], ['📍', 'round_pushpin', 'location'], ['📎', 'paperclip', 'attach'], ['🔗', 'link', 'url'],
  ['🔒', 'lock', 'private secure'], ['🔓', 'unlock', 'open'], ['🔑', 'key', 'password'], ['🔨', 'hammer', 'tool'],
  ['🔧', 'wrench', 'tool fix'], ['🔩', 'nut_and_bolt', 'tool'], ['⚙️', 'gear', 'settings'], ['🧲', 'magnet', 'attract'],
  ['🧪', 'test_tube', 'science'], ['🔬', 'microscope', 'science'], ['🔭', 'telescope', 'science'], ['💡', 'bulb', 'idea light'],
  ['🔦', 'flashlight', 'light'], ['🕯️', 'candle', 'light'], ['📚', 'books', 'read'], ['📖', 'book', 'read'],
  ['📝', 'memo', 'note write'], ['✏️', 'pencil2', 'write'], ['🖊️', 'pen', 'write'], ['📏', 'straight_ruler', 'measure'],
  ['📦', 'package', 'box'], ['💰', 'moneybag', 'money'], ['💵', 'dollar', 'money'], ['💳', 'credit_card', 'pay'],
  ['💎', 'gem', 'diamond'], ['⚖️', 'scales', 'balance'], ['🛡️', 'shield', 'protect'], ['🗡️', 'dagger', 'sword'],
  ['⚔️', 'crossed_swords', 'fight'], ['🏹', 'bow_and_arrow', 'archery'], ['🪄', 'magic_wand', 'magic'], ['🧨', 'firecracker', 'boom'],
  ['🎨', 'art', 'paint palette'], ['🖌️', 'paintbrush', 'paint'], ['🖼️', 'framed_picture', 'art'], ['🎬', 'clapper', 'movie'],
  ['🎭', 'performing_arts', 'theater'], ['🎪', 'circus_tent', 'circus'], ['🎟️', 'tickets', 'ticket'], ['🎫', 'admission_tickets', 'ticket'],
  ['⏩', 'fast_forward', 'skip'], ['⏪', 'rewind', 'back'], ['▶️', 'arrow_forward', 'play'], ['⏸️', 'pause_button', 'pause'],
  ['⏹️', 'stop_button', 'stop'], ['🔄', 'arrows_counterclockwise', 'refresh'], ['🔁', 'repeat', 'loop'], ['🔀', 'twisted_rightwards_arrows', 'shuffle'],
  ['➕', 'heavy_plus_sign', 'add'], ['➖', 'heavy_minus_sign', 'minus'], ['➗', 'heavy_division_sign', 'divide'], ['✖️', 'heavy_multiplication_x', 'multiply'],
  ['♾️', 'infinity', 'forever'], ['💲', 'heavy_dollar_sign', 'money'], ['™️', 'tm', 'trademark'], ['©️', 'copyright', 'c'],
  ['🔴', 'red_circle', 'record live'], ['🟠', 'orange_circle', 'orange'], ['🟡', 'yellow_circle', 'yellow'], ['🟢', 'green_circle', 'green'],
  ['🔵', 'blue_circle', 'blue'], ['🟣', 'purple_circle', 'purple'], ['⚫', 'black_circle', 'black'], ['⚪', 'white_circle', 'white'],
  ['🟥', 'red_square', 'red'], ['🟦', 'blue_square', 'blue'], ['🟩', 'green_square', 'green'], ['🟨', 'yellow_square', 'yellow'],
  ['🔺', 'small_red_triangle', 'up'], ['🔻', 'small_red_triangle_down', 'down'], ['🔶', 'large_orange_diamond', 'diamond'], ['🔷', 'large_blue_diamond', 'diamond'],
];

export const EMOJI_LIST: EmojiEntry[] = raw.map(([emoji, name, keywords]) => ({
  emoji,
  name,
  keywords: keywords.split(' '),
  group: categorize(emoji, name),
}));

function categorize(emoji: string, name: string): string {
  const people = ['grinning','smiley','smile','grin','laughing','sweat_smile','rofl','joy','slight_smile','upside_down','wink','blush','innocent','smiling_face_with_3_hearts','heart_eyes','star_struck','kissing_heart','kissing','kissing_closed_eyes','yum','stuck_out_tongue','stuck_out_tongue_winking_eye','zany_face','stuck_out_tongue_closed_eyes','money_mouth','hugging','face_with_hand_over_mouth','shushing','thinking','zipper_mouth','raised_eyebrow','neutral_face','expressionless','no_mouth','smirk','unamused','roll_eyes','grimacing','lying','relieved','pensive','sleepy','drooling','sleeping','mask','face_with_thermometer','face_with_head_bandage','nauseated','vomiting','sneezing','hot_face','cold_face','woozy','dizzy_face','exploding_head','cowboy','partying_face','sunglasses','nerd','monocle','confused','worried','slightly_frowning','open_mouth','hushed','astonished','flushed','pleading','frowning','anguished','fearful','cold_sweat','disappointed_relieved','cry','sob','scream','confounded','persevere','disappointed','sweat','weary','tired_face','yawning_face','triumph','rage','angry','cursing_face','smiling_imp','imp','skull','skull_crossbones','poop','clown','ghost','alien','robot','smiley_cat','smile_cat','joy_cat','heart_eyes_cat','see_no_evil','hear_no_evil','speak_no_evil','wave','raised_back_of_hand','hand','vulcan_salute','ok_hand','pinched_fingers','v','crossed_fingers','love_you_gesture','metal','call_me_hand','point_left','point_right','point_up_2','point_down','point_up','thumbsup','thumbsdown','fist','fist_oncoming','fist_left','fist_right','clap','raised_hands','open_hands','palms_up_together','handshake','pray','writing_hand','nail_care','muscle','mechanical_arm','eyes','eye','brain','anatomical_heart','bone','crown','tophat','mortar_board','lipstick','ring','dark_sunglasses','goggles','tshirt','jeans','socks','dress'];
  if (people.includes(name)) return 'Smileys & People';
  if (['dog','cat','mouse','hamster','rabbit','fox','bear','panda','koala','tiger','lion','cow','pig','frog','monkey_face','chicken','penguin','bird','duck','eagle','owl','unicorn','bee','bug','butterfly','snail','beetle','turtle','snake','octopus','squid','shrimp','crab','blowfish','tropical_fish','fish','dolphin','whale','shark','crocodile','cherry_blossom','rose','sunflower','cactus','evergreen_tree','deciduous_tree','four_leaf_clover','maple_leaf','crescent_moon','star','star2','sparkles','sunny','partly_sunny','cloud','cloud_rain','thunder_cloud_rain','snowflake','fire','droplet','ocean','rainbow','zap','earth_africa'].includes(name)) return 'Animals & Nature';
  if (['pizza','hamburger','fries','hotdog','popcorn','sushi','ramen','doughnut','cookie','coffee','tea','bubble_tea','beer','beers','clinking_glasses','wine_glass','cocktail','cup_with_straw','apple','banana','strawberry','watermelon','grapes','cherries','birthday','cake','cupcake'].includes(name)) return 'Food & Drink';
  if (['soccer','basketball','football','baseball','tennis','volleyball','8ball','ping_pong','boxing_glove','dart','trophy','first_place_medal','second_place_medal','third_place_medal','medal','video_game','joystick','game_die','car','taxi','bus','police_car','ambulance','fire_engine','rocket','airplane','helicopter','sailboat','bike','kick_scooter'].includes(name)) return 'Activities';
  if (/heart|100|anger|boom|dizzy|sweat_drops|dash|hole|bomb|speech_balloon|thought_balloon|zzz|check_mark|x$|^o$|exclamation|question|warning|no_entry_sign|underage|name_badge|mute|speaker|loud_sound|loudspeaker|mega|bell|no_bell|copyright|tm|infinity|heavy_|record|circle|square|triangle|diamond|arrow|pause|stop|refresh|repeat|shuffle|tools|sign/.test(name) || /circle|square|triangle|diamond/.test(name)) return 'Symbols';
  return 'Objects';
}

export const EMOJI_GROUPS = ['Smileys & People', 'Animals & Nature', 'Food & Drink', 'Activities', 'Objects', 'Symbols'];

const byName = new Map(EMOJI_LIST.map((e) => [e.name, e.emoji]));

export function shortcodeToEmoji(name: string): string | null {
  return byName.get(name) ?? null;
}

export function searchEmoji(query: string): EmojiEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return EMOJI_LIST;
  return EMOJI_LIST.filter((e) => e.name.includes(q) || e.keywords.some((k) => k.includes(q)) || e.emoji === q);
}

/** Recent emoji used as fallback quick reactions. */
export const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🔥'];
