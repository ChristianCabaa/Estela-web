module.exports = {
  async getStreams(tmdbId, mediaType, season, episode) {
    const response = await fetch("https://api.estela.example/catalog", {
      method: "GET",
      headers: { "accept": "application/json" }
    });
    const metadata = await response.json();

    const suffix = mediaType === "tv" ? `-s${season}-e${episode}` : "";
    return [{
      name: "Estela Runtime Fixture",
      title: `${metadata.title} (${tmdbId})${suffix}`,
      url: `https://cdn.estela.example/media/${tmdbId}${suffix}.mp4`,
      quality: "1080p",
      headers: { "user-agent": "EstelaRuntimeTest/1.0" },
      subtitles: [{
        url: "https://cdn.estela.example/subtitles/es.vtt",
        lang: "spa",
        label: "Español"
      }]
    }];
  }
};
