const {Client, GatewayIntentBits, SlashCommandBuilder} = require('discord.js')
const voice = require('@discordjs/voice')
const fs = require('node:fs')
const path = require('node:path')
const {spawn} = require('node:child_process')
const ffmpeg = require('@ffmpeg-installer/ffmpeg').path
const folder = path.join(__dirname, 'muzyka')
const sessions = new Map()
const client = new Client({intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates]})
const commands = [
  new SlashCommandBuilder().setName('play').setDescription('Odtwórz utwór lub dodaj go do kolejki')
    .addStringOption(o => o.setName('tytul').setDescription('Tytuł utworu').setMaxLength(150))
    .addAttachmentOption(o => o.setName('plik').setDescription('Plik audio z Discorda')),
  new SlashCommandBuilder().setName('skip').setDescription('Pomiń utwór'),
  new SlashCommandBuilder().setName('stop').setDescription('Wyczyść kolejkę i rozłącz bota')
]

function normalize(text) {
  return text.toLowerCase().replace(/ł/g,'l').normalize('NFD').replace(/\p{M}/gu,'')
    .replace(/[^\p{L}\p{N}]+/gu,' ').trim()
}

async function findTrack(query) {
  const files = fs.readdirSync(folder, {withFileTypes:true})
    .filter(f => f.isFile() && /\.(mp3|wav|flac|ogg|m4a|opus)$/i.test(f.name))
    .map(f => ({name:f.name, title:normalize(path.parse(f.name).name)}))
  const titles = [normalize(query)]
  if (process.env.YOUTUBE_API_KEY) {
    try {
      const url = new URL('https://www.googleapis.com/youtube/v3/search')
      url.search = new URLSearchParams({part:'snippet',type:'video',maxResults:1,q:query})
      const response = await fetch(url,{headers:{'X-Goog-Api-Key':process.env.YOUTUBE_API_KEY},signal:AbortSignal.timeout(5000)})
      if (!response.ok) throw Error()
      const title = (await response.json()).items[0]?.snippet.title
      if (title) titles.push(normalize(title))
    } catch { console.warn('Wyszukiwanie YouTube niedostępne. Sprawdzam lokalne pliki.') }
  }
  for (const title of titles.filter(Boolean)) {
    const exact = files.find(f => f.title === title)
    if (exact) return exact.name
    const matches = files.filter(f => f.title && (f.title.includes(title) || title.includes(f.title)))
    if (matches.length === 1) return matches[0].name
  }
}

function close(session) {
  if (sessions.get(session.id) !== session) return
  sessions.delete(session.id)
  session.abort?.abort()
  session.process?.kill()
  session.player.stop(true)
  session.connection.destroy()
}

function next(session) {
  if (sessions.get(session.id) !== session) return
  session.abort?.abort()
  session.process?.kill()
  const file = session.queue.shift()
  if (!file) return close(session)
  const process = spawn(ffmpeg,['-nostdin','-loglevel','error','-i',file.url ? 'pipe:0' : path.join(folder,file.name),
    '-vn','-f','s16le','-ar','48000','-ac','2','pipe:1'],{stdio:[file.url ? 'pipe' : 'ignore','pipe','inherit'],windowsHide:true})
  session.process = process
  if (file.url) {
    const controller = new AbortController()
    session.abort = controller
    fetch(file.url,{signal:controller.signal,redirect:'error'}).then(response => {
      if (!response.ok || !response.body) throw Error('Błąd pobierania pliku')
      return require('node:stream/promises').pipeline(
        require('node:stream').Readable.fromWeb(response.body),process.stdin)
    }).catch(() => process.kill())
  }
  process.on('error', err => {
    console.error(err.message)
    if (session.process === process) close(session)
  })
  session.player.play(voice.createAudioResource(process.stdout,{inputType:voice.StreamType.Raw}))
}

async function handle(i) {
  const id = i.guildId
  const channel = i.guild.members.cache.get(i.user.id)?.voice.channel
  if (!channel) return 'Wejdź na kanał głosowy.'
  let session = sessions.get(id)
  if (session && session.channel !== channel.id) return 'Dołącz do kanału, na którym gra bot.'
  if (i.commandName !== 'play') {
    if (!session) return 'Kolejka jest pusta.'
    if (i.commandName === 'stop') {
      close(session)
      return 'Zatrzymano odtwarzanie.'
    }
    session.player.stop(true)
    return 'Pominięto utwór.'
  }
  const upload = i.options.getAttachment('plik')
  const query = i.options.getString('tytul')
  if (Boolean(upload) === Boolean(query)) return 'Podaj tytuł albo załącz plik.'
  if (upload && !upload.contentType?.startsWith('audio/')) return 'Wybierz plik audio.'
  const name = upload?.name ?? await findTrack(query)
  const file = name && {name,url:upload?.url}
  if (!file) return 'Dodaj plik do folderu muzyka lub podaj dokładniejszy tytuł.'
  session = sessions.get(id)
  if (session) {
    if (session.channel !== channel.id) return 'Bot gra już na innym kanale.'
    session.queue.push(file)
    return 'Dodano do kolejki • ' + file.name
  }
  const connection = voice.joinVoiceChannel({guildId:id,channelId:channel.id,adapterCreator:i.guild.voiceAdapterCreator})
  const player = voice.createAudioPlayer()
  session = {id, channel:channel.id, connection, player, queue:[file]}
  sessions.set(id,session)
  connection.subscribe(player)
  connection.on('error',err => console.error(err.message))
  connection.on(voice.VoiceConnectionStatus.Disconnected,() => close(session))
  player.on('error',err => console.error(err.message))
  player.on(voice.AudioPlayerStatus.Idle,() => next(session))
  try {
    await voice.entersState(connection,voice.VoiceConnectionStatus.Ready,15000)
    next(session)
    return 'Gram • ' + file.name
  } catch {
    close(session)
    return 'Nie udało się połączyć. Sprawdź uprawnienia bota na kanale.'
  }
}

client.on('interactionCreate', async i => {
  if (!i.isChatInputCommand() || !i.inGuild()) return
  try {
    await i.deferReply()
    await i.editReply({content:await handle(i),allowedMentions:{parse:[]}})
  } catch (err) {
    console.error(err.message)
    if (i.deferred) await i.editReply('Błąd odtwarzania.').catch(console.error)
  }
})
if (require.main === module) {
  const {DISCORD_TOKEN, SERVER_ID} = process.env
  if (!DISCORD_TOKEN || !SERVER_ID) throw Error('Ustaw DISCORD_TOKEN i SERVER_ID')
  if (process.env.PORT) {
    require('node:http').createServer((req,res) => {
      res.writeHead(client.isReady() ? 200 : 503)
      res.end(client.isReady() ? 'OK' : 'Connecting')
    }).listen(Number(process.env.PORT),'0.0.0.0')
  }
  client.once('clientReady',async () => {
    try {
      const guild = await client.guilds.fetch(SERVER_ID)
      for (const command of commands) await guild.commands.create(command.toJSON())
      console.log('Bot gotowy • ' + guild.name)
    } catch (err) {
      console.error(err.message)
      client.destroy()
    }
  })
  client.login(DISCORD_TOKEN).catch(err => console.error(err.message))
}
module.exports = {findTrack,commands}

