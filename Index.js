const { Client, GatewayIntentBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle, Events, StringSelectMenuBuilder } = require('discord.js');
const fs = require('fs');

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds, 
        GatewayIntentBits.GuildMessages, 
        GatewayIntentBits.MessageContent, 
        GatewayIntentBits.GuildMembers
    ]
});

const PREFIX = '!';
const DATA_FILE = './leaderboard.json';
const CASINO_NAME = 'Sakuta Casino';
const CASINO_COLOR = 0xd4a5ff; // Sakuta Lavender/Pink
const activePvPs = new Map();

// --- CONFIG ---
const ADMIN_ROLES = ['1487465586996019231', '1487465653878128640', '1487465724174799020', '1487465806261653705'];
const CF_STAGES = [2, 4, 8, 16]; 
const DAILY_AMOUNT = 500;

// --- Data Helpers ---
function getData() {
    if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, JSON.stringify({ users: {} }));
    try {
        return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    } catch (e) { return { users: {} }; }
}

function saveData(data) { fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2)); }

function getUser(userId, username) {
    const data = getData();
    if (!data.users[userId]) {
        data.users[userId] = { name: username, wins: 0, gems: 1000, wagered: 0, profit: 0, lastDaily: 0 };
        saveData(data);
    }
    return data.users[userId];
}

function updateStats(userId, wager, netChange) {
    const data = getData();
    if (data.users[userId]) {
        data.users[userId].wagered += wager;
        data.users[userId].profit += netChange;
        data.users[userId].gems += netChange;
        saveData(data);
    }
}

const wait = (ms) => new Promise(res => setTimeout(res, ms));

// ========================
// MESSAGE COMMANDS
// ========================
client.on(Events.MessageCreate, async (message) => {
    if (!message.content.startsWith(PREFIX) || message.author.bot) return;

    const args = message.content.slice(PREFIX.length).trim().split(/ +/);
    const command = args.shift().toLowerCase();
    const isAdmin = message.member?.roles.cache.some(role => ADMIN_ROLES.includes(role.id));

    // 1. BALANCE
    if (command === 'bal' || command === 'balance') {
        const u = getUser(message.author.id, message.author.username);
        const eb = new EmbedBuilder()
            .setAuthor({ name: `${message.author.username}'s Vault`, iconURL: message.author.displayAvatarURL() })
            .setThumbnail(message.author.displayAvatarURL())
            .setColor(u.profit >= 0 ? 0x2ecc71 : 0xe74c3c)
            .addFields(
                { name: '💎 Gems', value: `**${u.gems.toLocaleString()}**`, inline: true },
                { name: '📊 Wagered', value: `**${u.wagered.toLocaleString()}**`, inline: true },
                { name: '📈 Profit', value: `**${u.profit >= 0 ? '+' : ''}${u.profit.toLocaleString()}**`, inline: true }
            )
            .setFooter({ text: `Powered by ${CASINO_NAME}` });
        return message.channel.send({ embeds: [eb] });
    }

    // 2. DAILY
    if (command === 'daily') {
        const data = getData();
        const u = getUser(message.author.id, message.author.username);
        const cooldown = 86400000; 
        if (Date.now() - (u.lastDaily || 0) < cooldown) {
            const rem = Math.floor((cooldown - (Date.now() - u.lastDaily)) / 3600000);
            return message.reply(`⏳ You've already claimed! Return in **${rem}h**.`);
        }
        data.users[message.author.id].gems += DAILY_AMOUNT;
        data.users[message.author.id].lastDaily = Date.now();
        saveData(data);
        return message.reply(`🌸 **Sakuta Daily Reward:** You received **💎 ${DAILY_AMOUNT}** gems!`);
    }

    // 3. LEADERBOARD
    if (command === 'lb' || command === 'leaderboard') {
        const data = getData();
        const sorted = Object.entries(data.users).sort(([, a], [, b]) => b.gems - a.gems).slice(0, 10);
        const lbText = sorted.map(([id, user], i) => `**${i + 1}.** ${user.name} — 💎 \`${user.gems.toLocaleString()}\``).join('\n');
        return message.channel.send({ embeds: [new EmbedBuilder().setTitle(`🏆 ${CASINO_NAME} Top Rollers`).setDescription(lbText || 'The casino is currently empty!').setColor(CASINO_COLOR).setFooter({ text: 'Made By HexGG' })] });
    }

    // 4. STATUS
    if (command === 'status') {
        const statusEb = new EmbedBuilder()
            .setTitle(`🟢 ${CASINO_NAME} Online`)
            .addFields(
                { name: '📡 Heartbeat', value: `\`${client.ws.ping}ms\``, inline: true },
                { name: '🆙 Uptime', value: `\`${(process.uptime() / 60).toFixed(1)}m\``, inline: true }
            )
            .setColor(0x2ecc71).setFooter({ text: 'Systems Nominal' });
        return message.channel.send({ embeds: [statusEb] });
    }

    // 5. HELP
    if (command === 'help') {
        const hEb = new EmbedBuilder()
            .setTitle(`🌸 ${CASINO_NAME} Command Menu`)
            .setColor(CASINO_COLOR)
            .addFields(
                { name: '💰 Economy', value: '`!bal`, `!lb`, `!daily`, `!status`' },
                { name: '🎲 Games', value: '`!cf <bet>`, `!dice <bet>`, `!limbo <bet> <mult>`' },
                { name: '⚔️ Multi-Player', value: '`!pvp` (Open the arena)' }
            )
            .setFooter({ text: 'Made By HexGG' });
        return message.channel.send({ embeds: [hEb] });
    }

    // 6. COINFLIP (Wait + Re-select)
    if (command === 'cf' || command === 'coinflip') {
        const bet = parseInt(args[0]);
        const u = getUser(message.author.id, message.author.username);
        if (isNaN(bet) || bet <= 0 || u.gems < bet) return message.reply("❌ Invalid bet.");

        const getRow = () => new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('cf_heads').setLabel('Heads').setStyle(ButtonStyle.Primary).setEmoji('🪙'),
            new ButtonBuilder().setCustomId('cf_tails').setLabel('Tails').setStyle(ButtonStyle.Secondary).setEmoji('🪙')
        );

        const msg = await message.channel.send({ 
            embeds: [new EmbedBuilder().setTitle('🪙 Coinflip').setDescription(`Wager: **💎 ${bet}**\nChoose your side to start the streak!`).setColor(CASINO_COLOR)], 
            components: [getRow()] 
        });

        const collector = msg.createMessageComponentCollector({ filter: i => i.user.id === message.author.id, time: 60000 });
        let stage = 0;

        collector.on('collect', async (i) => {
            if (i.customId === 'cashout') {
                const win = Math.floor(bet * CF_STAGES[stage - 1]);
                updateStats(i.user.id, bet, win - bet);
                return i.update({ embeds: [new EmbedBuilder().setTitle('💰 Success!').setDescription(`You walked away with **💎 ${win}**!`).setColor(0x2ecc71)], components: [] });
            }
            if (i.customId === 'risk_again') return i.update({ components: [getRow()] });

            await i.update({ embeds: [new EmbedBuilder().setTitle('🪙 Spinning...').setDescription('Good luck!').setColor(0x3498db)], components: [] });
            await wait(1500);

            const landed = Math.random() > 0.5 ? 'Heads' : 'Tails';
            if (i.customId.includes(landed.toLowerCase())) {
                const mult = CF_STAGES[stage++];
                if (stage >= CF_STAGES.length) {
                    updateStats(i.user.id, bet, (bet * mult) - bet);
                    return i.editReply({ embeds: [new EmbedBuilder().setTitle('🔥 JACKPOT!').setDescription(`Landed **${landed}**! Final payout: **💎 ${bet * mult}**`).setColor(0xFFD700)] });
                }
                const riskRow = new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId('risk_again').setLabel(`Double Up (${CF_STAGES[stage]}x)`).setStyle(ButtonStyle.Danger),
                    new ButtonBuilder().setCustomId('cashout').setLabel(`Take (${mult}x)`).setStyle(ButtonStyle.Success)
                );
                await i.editReply({ embeds: [new EmbedBuilder().setTitle('✨ Safe!').setDescription(`It was **${landed}**. Current win: **${mult}x**. Risk it?`).setColor(0x2ecc71)], components: [riskRow] });
            } else {
                updateStats(i.user.id, bet, -bet);
                await i.editReply({ embeds: [new EmbedBuilder().setTitle('💀 Busted').setDescription(`Landed **${landed}**. The house wins this one.`).setColor(0xe74c3c)] });
                collector.stop();
            }
        });
    }

    // 7. DICE (60% WIN RATE)
    if (command === 'dice') {
        const bet = parseInt(args[0]);
        const u = getUser(message.author.id, message.author.username);
        if (isNaN(bet) || bet <= 0 || u.gems < bet) return message.reply("❌ Invalid bet.");
        const isWin = Math.random() < 0.6;
        const uR = isWin ? Math.floor(Math.random() * 3) + 4 : Math.floor(Math.random() * 3) + 1;
        const bR = isWin ? Math.floor(Math.random() * 3) + 1 : Math.floor(Math.random() * 3) + 4;
        updateStats(message.author.id, bet, isWin ? bet : -bet);
        return message.channel.send({ embeds: [new EmbedBuilder().setTitle(isWin ? "🎉 High Roller!" : "💀 Hard Luck").addFields({ name: 'Your Dice', value: `🎲 ${uR}`, inline: true }, { name: 'Dealer', value: `🎲 ${bR}`, inline: true }).setColor(isWin ? 0x2ecc71 : 0xe74c3c).setFooter({ text: CASINO_NAME })] });
    }

    // 8. LIMBO
    if (command === 'limbo') {
        const bet = parseInt(args[0]), target = parseFloat(args[1]);
        const u = getUser(message.author.id, message.author.username);
        if (isNaN(bet) || isNaN(target) || target <= 1.0 || u.gems < bet) return message.reply("❌ `!limbo <bet> <target>`");
        const res = (0.98 / Math.random()).toFixed(2);
        const won = parseFloat(res) >= target;
        updateStats(message.author.id, bet, won ? Math.floor(bet * target) - bet : -bet);
        return message.channel.send({ embeds: [new EmbedBuilder().setTitle(won ? "🚀 To the Moon!" : "💥 Crashed").setDescription(`Target: ${target}x | Dropped: ${res}x`).setColor(won ? 0x2ecc71 : 0xe74c3c)] });
    }

    // 9. PVP & ROLL
    if (command === 'pvp') {
        const row = new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('pvp_type').setPlaceholder('Choose Your Duel').addOptions([{ label: 'Dice Duel', value: 'dice', emoji: '🎲' }, { label: 'RPS Duel', value: 'rps', emoji: '✂️' }]));
        return message.channel.send({ embeds: [new EmbedBuilder().setTitle(`⚔️ ${CASINO_NAME} Arena`).setDescription('Best of 3 wins the stake. Choose your game.').setColor(0x9b59b6)], components: [row] });
    }

    if (command === 'roll') {
        const m = activePvPs.get(message.channel.id);
        if (!m || m.mode !== 'dice' || !m.player2 || m.rolls[message.author.id]) return;
        m.rolls[message.author.id] = Math.floor(Math.random() * 100) + 1;
        message.channel.send(`🎲 **${message.author.username}** rolled **${m.rolls[message.author.id]}**`);
        if (m.rolls[m.player1.id] && m.rolls[m.player2.id]) {
            if (m.rolls[m.player1.id] > m.rolls[m.player2.id]) m.score1++; else if (m.rolls[m.player2.id] > m.rolls[m.player1.id]) m.score2++;
            m.rolls = {};
            if (m.score1 >= 2 || m.score2 >= 2) {
                const w = m.score1 >= 2 ? m.player1 : m.player2;
                updateStats(w.id, m.stake, m.stake); updateStats(m.score1 >= 2 ? m.player2.id : m.player1.id, m.stake, -m.stake);
                activePvPs.delete(message.channel.id);
                return message.channel.send(`🏆 **${w.username}** conquered the arena and won **💎 ${m.stake}**!`);
            }
            message.channel.send(`🚩 **Score:** ${m.player1.username} [${m.score1}] - [${m.score2}] ${m.player2.username}`);
        }
    }

    // 10. ADMIN
    if (isAdmin) {
        if (command === 'add_balance') {
            const t = message.mentions.users.first(), a = parseInt(args[1]);
            if (!t || isNaN(a)) return;
            const d = getData(); getUser(t.id, t.username); d.users[t.id].gems += a; saveData(d);
            return message.reply(`✅ Credited ${a} gems to ${t.username}`);
        }
        if (command === 'reset_data') {
            const t = message.mentions.users.first();
            if (!t) return;
            const d = getData(); delete d.users[t.id]; saveData(d);
            return message.reply(`🧹 Accounts wiped for ${t.tag}`);
        }
    }
});

// ========================
// INTERACTION HANDLERS
// ========================
client.on(Events.InteractionCreate, async (i) => {
    if (i.isStringSelectMenu() && i.customId === 'pvp_type') {
        const modal = new ModalBuilder().setCustomId(`modal_pvp_${i.values[0]}`).setTitle(`Host ${i.values[0].toUpperCase()}`);
        modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('stake').setLabel("Bet Amount").setStyle(TextInputStyle.Short)));
        return i.showModal(modal);
    }
    if (i.isModalSubmit() && i.customId.startsWith('modal_pvp_')) {
        const mode = i.customId.split('_')[2], stake = parseInt(i.fields.getTextInputValue('stake'));
        if (isNaN(stake) || getUser(i.user.id, i.user.username).gems < stake) return i.reply({ content: "Insufficient funds.", ephemeral: true });
        activePvPs.set(i.channel.id, { player1: i.user, stake, mode, score1: 0, score2: 0, rolls: {}, p1C: null, p2C: null });
        i.reply({ content: `⚔️ **${i.user.username}** hosted a **${mode}** match for **💎 ${stake}**!`, components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('join_pvp').setLabel('Enter Arena').setStyle(ButtonStyle.Danger))] });
    }
    if (i.isButton() && i.customId === 'join_pvp') {
        const p = activePvPs.get(i.channel.id);
        if (!p || i.user.id === p.player1.id || getUser(i.user.id, i.user.username).gems < p.stake) return i.reply({ content: "Join failed.", ephemeral: true });
        p.player2 = i.user;
        if (p.mode === 'rps') {
            const rpsRow = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('rps_r').setLabel('Rock').setStyle(ButtonStyle.Secondary).setEmoji('🪨'), new ButtonBuilder().setCustomId('rps_p').setLabel('Paper').setStyle(ButtonStyle.Secondary).setEmoji('📄'), new ButtonBuilder().setCustomId('rps_s').setLabel('Scissors').setStyle(ButtonStyle.Secondary).setEmoji('✂️'));
            return i.update({ content: `⚔️ **Sakuta Duel:** Moves locked. Fight!`, components: [rpsRow] });
        }
        await i.update({ content: `⚔️ **Sakuta Duel:** Use \`!roll\`!`, components: [] });
    }
    if (i.isButton() && i.customId.startsWith('rps_')) {
        const m = activePvPs.get(i.channel.id);
        if (!m || (i.user.id !== m.player1.id && i.user.id !== m.player2.id)) return;
        if (i.user.id === m.player1.id) m.p1C = i.customId.split('_')[1]; else m.p2C = i.customId.split('_')[1];
        await i.reply({ content: "Selection locked.", ephemeral: true });
        if (m.p1C && m.p2C) {
            const c1 = m.p1C, c2 = m.p2C; m.p1C = null; m.p2C = null;
            if (c1 !== c2) { if ((c1==='r'&&c2==='s') || (c1==='p'&&c2==='r') || (c1==='s'&&c2==='p')) m.score1++; else m.score2++; }
            if (m.score1 >= 2 || m.score2 >= 2) {
                const w = m.score1 >= 2 ? m.player1 : m.player2;
                updateStats(w.id, m.stake, m.stake); updateStats(m.score1 >= 2 ? m.player2.id : m.player1.id, m.stake, -m.stake);
                activePvPs.delete(i.channel.id); return i.channel.send(`🏆 **${w.username}** claimed the RPS victory!`);
            }
            i.channel.send(`🚩 **Score:** ${m.player1.username} [${m.score1}] - [${m.score2}] ${m.player2.username}`);
        }
    }
});

client.login('MTQ3NTYwNjU0ODA0MTY5NTI2Mw.GN8ANO.cT8IR73rT0hEkmnwIwKM5RapAGFAqPdHc8NvvM');
