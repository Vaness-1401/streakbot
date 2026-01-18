require("dotenv").config();
const { REST, Routes, SlashCommandBuilder } = require("discord.js");

const commands = [
  new SlashCommandBuilder()
    .setName("streak")
    .setDescription("Streak system")
    .addSubcommand(sc =>
      sc.setName("pair")
        .setDescription("Buat streak bareng teman")
        .addUserOption(o => o.setName("user").setDescription("Teman kamu").setRequired(true))
    )
    .addSubcommand(sc =>
      sc.setName("check").setDescription("Cek streak kamu")
    )
    .addSubcommand(sc =>
      sc.setName("leaderboard").setDescription("Leaderboard streak")
    )
    .addSubcommand(sc =>
      sc.setName("channel")
        .setDescription("Set channel khusus streak")
        .addChannelOption(o => o.setName("channel").setDescription("Channel streak").setRequired(true))
    )
    .toJSON()
];

const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_TOKEN);

(async () => {
  await rest.put(
    Routes.applicationGuildCommands(process.env.CLIENT_ID, process.env.GUILD_ID),
    { body: commands }
  );
  console.log("✅ Slash commands deployed!");
})();
