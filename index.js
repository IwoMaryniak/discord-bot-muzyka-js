const { Client, GatewayIntentBits, SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { joinVoiceChannel, createAudioPlayer, createAudioResource, AudioPlayerStatus,
    VoiceConnectionStatus, entersState } = require('@discordjs/voice');
const { createServer } = require('node:http');
const { Readable } = require('node:stream');
const fs = require('node:fs');
const path = require('node:path');

const token = process.env.TOKEN_BOTA?.trim();
if (!token) throw new Error('Brak zmiennej TOKEN_BOTA');
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });
const queues = new Map();
const libraries = new Map();
const command = new SlashCommandBuilder()
    .setName('play')
    .setDescription('Odtwórz plik audio lub znajdź wcześniej dodane nagranie')
    .addAttachmentOption(option => option.setName('plik').setDescription('Plik audio'))
    .addStringOption(option => option.setName('piosenka').setDescription('Tytuł dodanego nagrania lub link do pliku audio z Discorda'));

createServer((req, res) => {
    res.writeHead(client.isReady() ? 200 : 503, { 'Content-Type': 'text/plain' });
    res.end(client.isReady() ? 'OK' : 'Connecting');
}).listen(Number(process.env.PORT || 10000), '0.0.0.0');

client.once('clientReady', async () => {
    console.log('Bot połączony z Discordem');
    try {
        await client.application.commands.set([command.toJSON()]);
        console.log('Zarejestrowano /play');
    } catch (error) {
        console.error('Rejestracja /play:', error.code);
    }
    const avatarPath = path.join(__dirname, 'avatar.gif');
    if (fs.existsSync(avatarPath) && !client.user.avatar) {
        await client.user.setAvatar(fs.readFileSync(avatarPath)).catch(() => console.warn('Błąd awatara'));
    }
});

function closeQueue(queue) {
    if (queues.get(queue.guildId) !== queue) return;
    queues.delete(queue.guildId);
    clearTimeout(queue.timer);
    queue.player.stop(true);
    if (queue.connection.state.status !== VoiceConnectionStatus.Destroyed) queue.connection.destroy();
}

async function playNext(queue) {
    if (queues.get(queue.guildId) !== queue) return;
    const file = queue.files.shift();
    if (!file) {
        queue.busy = false;
        queue.timer = setTimeout(() => closeQueue(queue), 180000);
        return;
    }
    try {
        await entersState(queue.connection, VoiceConnectionStatus.Ready, 20000);
        const response = await fetch(file.url, {
            redirect: 'error', signal: AbortSignal.timeout(600000)
        });
        if (!response.headers.get('content-type')?.startsWith('audio/')) {
            await response.body?.cancel();
            throw new Error('Nieprawidłowy format audio');
        }
        if (!response.ok || !response.body) throw new Error('Błąd pobierania pliku');
        if (queues.get(queue.guildId) !== queue) {
            await response.body.cancel();
            return;
        }
        queue.player.play(createAudioResource(Readable.fromWeb(response.body)));
    } catch (error) {
        console.error('Błąd odtwarzania:', error.name);
        if (queue.connection.state.status !== VoiceConnectionStatus.Ready) return closeQueue(queue);
        await playNext(queue);
    }
}

client.on('interactionCreate', async interaction => {
    if (!interaction.isChatInputCommand() || interaction.commandName !== 'play') return;
    try {
        await interaction.deferReply();
        const channel = interaction.guild?.voiceStates.cache.get(interaction.user.id)?.channel;
        if (!channel) return interaction.editReply('Najpierw dołącz do kanału głosowego.');
        if (!channel.permissionsFor(interaction.guild.members.me)?.has([PermissionFlagsBits.Connect, PermissionFlagsBits.Speak])) {
            return interaction.editReply('Potrzebuję uprawnień do łączenia się i mówienia na tym kanale.');
        }
        const upload = interaction.options.getAttachment('plik');
        const query = interaction.options.getString('piosenka')?.trim();
        if (Boolean(upload) === Boolean(query)) {
            return interaction.editReply('Podaj jeden plik albo tytuł lub link do wcześniej dodanego pliku.');
        }
        if (upload && !upload.contentType?.startsWith('audio/')) {
            return interaction.editReply('Wybierz plik audio.');
        }
        const library = libraries.get(interaction.guildId) || new Map();
        const title = query?.toLocaleLowerCase('pl');
        const link = query?.match(/^https:\/\/cdn\.discordapp\.com\/attachments\/\d+\/(\d+)\/([^/?#]+\.(?:mp3|wav|ogg|flac|m4a|opus|aac))(?:\?[^#\s]*)?$/i);
        const direct = link && { id: link[1], name: link[2], url: query };
        const file = upload || direct || [...library.values()].find(item =>
            item.url === query || item.name.toLocaleLowerCase('pl').replace(/\.[^.]+$/, '') === title
        );
        if (!file) return interaction.editReply('Wklej bezpośredni link do pliku audio z Discorda lub podaj tytuł dodanego nagrania.');
        let queue = queues.get(interaction.guildId);
        if (queue && queue.connection.joinConfig.channelId !== channel.id) {
            return interaction.editReply('Bot jest już na innym kanale głosowym.');
        }
        if (!queue) {
            const connection = joinVoiceChannel({
                channelId: channel.id, guildId: interaction.guildId,
                adapterCreator: interaction.guild.voiceAdapterCreator, selfDeaf: true
            });
            const player = createAudioPlayer();
            queue = { guildId: interaction.guildId, connection, player, files: [], busy: false };
            queues.set(queue.guildId, queue);
            connection.subscribe(player);
            connection.on(VoiceConnectionStatus.Disconnected, () => closeQueue(queue));
            connection.on('error', () => closeQueue(queue));
            player.on('error', error => console.error('Błąd odtwarzacza:', error.name));
            player.on(AudioPlayerStatus.Idle, () => playNext(queue));
        }
        clearTimeout(queue.timer);
        if (upload || direct) {
            library.set(file.id, file);
            if (library.size > 100) library.delete(library.keys().next().value);
            libraries.set(interaction.guildId, library);
        }
        queue.files.push(file);
        const queued = queue.busy;
        if (!queued) {
            queue.busy = true;
            void playNext(queue);
        }
        await interaction.editReply(queued ? 'Dodano plik do kolejki.' : 'Przygotowuję odtwarzanie.');
    } catch (error) {
        console.error('Błąd /play:', error.code || error.name);
        if (interaction.deferred) await interaction.editReply('Nie udało się uruchomić odtwarzania.').catch(() => {});
    }
});

client.login(token).catch(error => {
    console.error('Błąd logowania do Discorda:', error.code || error.name);
    process.exit(1);
});
