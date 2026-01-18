require("dotenv").config();
const { Client, GatewayIntentBits, EmbedBuilder, PermissionsBitField } = require("discord.js");
const cron = require("node-cron");
const { DateTime } = require("luxon");
const db = require("./db");

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
});

const DEFAULT_TZ = "Asia/Jakarta";

function todayInTZ(tz) {
  return DateTime.now().setZone(tz).toFormat("yyyy-LL-dd");
}

function normalizePair(a, b) {
  return a < b ? [a, b] : [b, a];
}

function badgeFor(streak) {
  if (streak >= 100) return { label: "Legend 100+", emoji: "🏅" };
  if (streak >= 30) return { label: "Elite 30+", emoji: "🥇" };
  if (streak >= 7) return { label: "Rising 7+", emoji: "🥈" };
  return { label: "Starter", emoji: "✨" };
}

function nextGoal(streak) {
  if (streak < 7) return 7;
  if (streak < 30) return 30;
  if (streak < 100) return 100;
  return (Math.floor(streak / 100) + 1) * 100;
}

function progressBar(streak, width = 10) {
  const goal = nextGoal(streak);
  const ratio = Math.max(0, Math.min(1, streak / goal));
  const filled = Math.round(ratio * width);
  const empty = width - filled;
  return {
    goal,
    bar: "█".repeat(filled) + "░".repeat(empty),
    percent: Math.round(ratio * 100),
  };
}

function embed(title, desc) {
  return new EmbedBuilder()
    .setTitle(title)
    .setDescription(desc)
    .setColor(0x8b5cf6)
    .setFooter({ text: "Streak Bot • Reply-to-Partner • Reset 00:00 WIB" })
    .setTimestamp();
}

async function isValidReplyToPartner(msg, partnerId) {
  // reply langsung ke pasangan
  if (msg.reference?.messageId) {
    try {
      const replied = await msg.channel.messages.fetch(msg.reference.messageId);
      if (replied?.author?.id === partnerId) return true;
    } catch {}
  }

  // fallback: mention pasangan (biar tidak terlalu ketat)
  return msg.mentions.users.has(partnerId);
}


client.on("messageCreate", async (msg) => {
  if (msg.author.bot || !msg.guild) return;

  const guildId = msg.guild.id;
  const userId = msg.author.id;

  db.get("SELECT * FROM settings WHERE guild_id = ?", [guildId], async (err, settings) => {
    if (err) return;
    const tz = settings?.timezone || DEFAULT_TZ;
    const day = todayInTZ(tz);

    if (settings?.streak_channel_id && settings.streak_channel_id !== msg.channel.id) return;

    db.all(
      `SELECT * FROM pairs WHERE guild_id = ? AND (user1 = ? OR user2 = ?)`,
      [guildId, userId, userId],
      async (err2, pairs) => {
        if (err2 || !pairs?.length) return;

        for (const p of pairs) {
          if (p.activity_day && p.activity_day !== day) {
            await new Promise(res => db.run(
              `UPDATE pairs SET user1_done = 0, user2_done = 0, activity_day = ? WHERE id = ?`,
              [day, p.id],
              res
            ));
            p.user1_done = 0; p.user2_done = 0; p.activity_day = day;
          }
          if (!p.activity_day) {
            await new Promise(res => db.run(`UPDATE pairs SET activity_day = ? WHERE id = ?`, [day, p.id], res));
            p.activity_day = day;
          }

          const isUser1 = p.user1 === userId;
          const partnerId = isUser1 ? p.user2 : p.user1;

          const ok = await isValidReplyToPartner(msg, partnerId);
          if (!ok) continue; // strict: only count valid reply

          const doneCol = isUser1 ? "user1_done" : "user2_done";
          const alreadyDone = (isUser1 && p.user1_done) || (!isUser1 && p.user2_done);
          if (alreadyDone) continue;

          await new Promise(res => db.run(`UPDATE pairs SET ${doneCol} = 1, activity_day = ? WHERE id = ?`, [day, p.id], res));

          const otherDone = isUser1 ? p.user2_done : p.user1_done;
          if (otherDone) {
            const newStreak = (p.current_streak || 0) + 1;
            const best = Math.max(newStreak, p.best_streak || 0);
            const bdg = badgeFor(newStreak);
            const pb = progressBar(newStreak);

            await new Promise(res => db.run(
              `UPDATE pairs
               SET current_streak = ?, best_streak = ?, last_increment_day = ?, user1_done = 0, user2_done = 0
               WHERE id = ?`,
              [newStreak, best, day, p.id],
              res
            ));

            const desc =
              `✅ <@${p.user1}> & <@${p.user2}> **saling balas** hari ini!\n\n` +
              `🔥 **Streak:** ${newStreak}  ${bdg.emoji} **${bdg.label}**\n` +
              `🏆 **Best:** ${best}\n\n` +
              `Progress to **${pb.goal}**: \`${pb.bar}\` **${pb.percent}%**`;

            msg.channel.send({ embeds: [embed("🔥 STREAK NAIK!", desc)] }).catch(() => {});
          }
        }
      }
    );
  });
});

client.on("interactionCreate", async (it) => {
  if (!it.isChatInputCommand()) return;
  if (it.commandName !== "streak") return;

  const sub = it.options.getSubcommand();
  const guildId = it.guildId;

  if (sub === "channel") {
    if (!it.member.permissions.has(PermissionsBitField.Flags.ManageGuild)) {
      return it.reply({ content: "Butuh permission **Manage Server**.", ephemeral: true });
    }
    const ch = it.options.getChannel("channel", true);

    db.run(
      `INSERT INTO settings(guild_id, streak_channel_id) VALUES(?, ?)
       ON CONFLICT(guild_id) DO UPDATE SET streak_channel_id = excluded.streak_channel_id`,
      [guildId, ch.id]
    );

    return it.reply({ embeds: [embed("✅ Channel Streak Diset", `Channel streak: ${ch}`)], ephemeral: true });
  }

  if (sub === "pair") {
    const user = it.options.getUser("user", true);
    if (user.bot) return it.reply({ content: "Tidak bisa pair dengan bot.", ephemeral: true });
    if (user.id === it.user.id) return it.reply({ content: "Tidak bisa pair dengan diri sendiri.", ephemeral: true });

    const [u1, u2] = normalizePair(it.user.id, user.id);

    db.get(
      `SELECT * FROM pairs WHERE guild_id = ? AND user1 = ? AND user2 = ?`,
      [guildId, u1, u2],
      (err, row) => {
        if (row) {
          const bdg = badgeFor(row.current_streak || 0);
          const pb = progressBar(row.current_streak || 0);
          return it.reply({
            embeds: [embed(
              "ℹ️ Sudah Ada",
              `Pair kamu dengan <@${user.id}> sudah ada.\n\n` +
              `🔥 **Streak:** ${row.current_streak}  ${bdg.emoji} **${bdg.label}**\n` +
              `🏆 **Best:** ${row.best_streak}\n` +
              `Progress to **${pb.goal}**: \`${pb.bar}\` **${pb.percent}%**\n\n` +
              `📌 Cara naik streak: **harus saling balas (Reply)** 1x per hari di channel streak.`
            )],
            ephemeral: true,
          });
        }

        db.run(
          `INSERT INTO pairs(guild_id, user1, user2, current_streak, best_streak, last_increment_day, activity_day, user1_done, user2_done)
           VALUES(?, ?, ?, 0, 0, NULL, NULL, 0, 0)`,
          [guildId, u1, u2]
        );

        return it.reply({
          embeds: [embed(
            "🤝 Pair Dibuat!",
            `Streak bareng: <@${u1}> × <@${u2}>\n\n` +
            `💬 **Anti-spam:** streak dihitung hanya jika kamu **Reply** pesan pasanganmu 1x per hari.\n` +
            `⏳ DM reminder jam **22:00 WIB** kalau belum lengkap.\n` +
            `🏅 Badge: **7 / 30 / 100** hari.`
          )],
        });
      }
    );
  }

  if (sub === "check") {
    const userId = it.user.id;

    db.all(
      `SELECT * FROM pairs WHERE guild_id = ? AND (user1 = ? OR user2 = ?)`,
      [guildId, userId, userId],
      (err, rows) => {
        if (!rows?.length) {
          return it.reply({ embeds: [embed("📭 Kosong", "Kamu belum punya pair streak.\nGunakan `/streak pair @teman`")], ephemeral: true });
        }

        const lines = rows.slice(0, 10).map((r) => {
          const other = r.user1 === userId ? r.user2 : r.user1;
          const bdg = badgeFor(r.current_streak || 0);
          const pb = progressBar(r.current_streak || 0);
          return `• <@${other}> — 🔥 **${r.current_streak}** ${bdg.emoji} (${bdg.label})\n  Progress → **${pb.goal}**: \`${pb.bar}\` ${pb.percent}%`;
        });

        return it.reply({
          embeds: [embed("📌 Streak Kamu", lines.join("\n"))],
          ephemeral: true,
        });
      }
    );
  }

  if (sub === "leaderboard") {
    db.all(
      `SELECT * FROM pairs WHERE guild_id = ? ORDER BY current_streak DESC, best_streak DESC LIMIT 10`,
      [guildId],
      (err, rows) => {
        if (!rows?.length) {
          return it.reply({ embeds: [embed("📭 Leaderboard Kosong", "Belum ada data streak di server ini.")], ephemeral: true });
        }

        const desc = rows.map((r, i) => {
          const bdg = badgeFor(r.current_streak || 0);
          return `**${i + 1}.** <@${r.user1}> × <@${r.user2}> — 🔥 **${r.current_streak}** ${bdg.emoji}`;
        }).join("\n");

        return it.reply({ embeds: [embed("🏆 Leaderboard Streak", desc)] });
      }
    );
  }
});

cron.schedule("0 0 * * *", () => {
  const day = todayInTZ(DEFAULT_TZ);

  db.all(`SELECT * FROM pairs`, [], (err, rows) => {
    if (err || !rows?.length) return;

    rows.forEach((p) => {
      // New day: clear flags and set activity_day
      if (p.activity_day && p.activity_day !== day) {
        db.run(`UPDATE pairs SET user1_done = 0, user2_done = 0, activity_day = ? WHERE id = ?`, [day, p.id]);
        return;
      }

      // If not completed today and they had partial progress -> break streak
      if (p.last_increment_day !== day && (p.user1_done || p.user2_done)) {
        db.run(`UPDATE pairs SET current_streak = 0, user1_done = 0, user2_done = 0 WHERE id = ?`, [p.id]);
      } else {
        db.run(`UPDATE pairs SET user1_done = 0, user2_done = 0 WHERE id = ?`, [p.id]);
      }
    });
  });

  console.log("✅ Daily reset WIB done:", day);
}, { timezone: DEFAULT_TZ });

cron.schedule("0 22 * * *", async () => {
  const day = todayInTZ(DEFAULT_TZ);

  db.all(`SELECT * FROM pairs WHERE current_streak > 0`, [], async (err, rows) => {
    if (err || !rows?.length) return;

    for (const p of rows) {
      if (p.last_increment_day === day) continue;

      const bdg = badgeFor(p.current_streak || 0);
      const pb = progressBar(p.current_streak || 0);

      const dmText =
        `⏳ **Reminder Streak!**\n\n` +
        `Streak kamu dengan <@${p.user1}> × <@${p.user2}> belum lengkap hari ini.\n` +
        `📌 Cara valid: harus **Reply** pesan pasanganmu 1x per hari.\n\n` +
        `🔥 Streak sekarang: **${p.current_streak}** ${bdg.emoji} (${bdg.label})\n` +
        `Progress → ${pb.goal}: \`${pb.bar}\` ${pb.percent}%\n\n` +
        `Kalau sampai **00:00 WIB** belum lengkap, streak bisa **putus**.`;

      try {
        const user1 = await client.users.fetch(p.user1);
        await user1.send(dmText).catch(() => {});
      } catch {}
      try {
        const user2 = await client.users.fetch(p.user2);
        await user2.send(dmText).catch(() => {});
      } catch {}
    }
  });

  console.log("✅ DM warning sent (22:00 WIB):", day);
}, { timezone: DEFAULT_TZ });

client.login(process.env.DISCORD_TOKEN);
