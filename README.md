# Lowest Wins

A card game for 2 to 6 players. Each player joins on their own phone with a 4-letter code, or you can pass one phone round. The server holds the deck, so nobody can see anyone else's cards.

## Files

- `server.js`: the game server. It needs nothing installed beyond Node.js.
- `engine.js`: the game rules. The server and the page both use it.
- `index.html`: the page players open.
- `package.json`: tells the hosting service how to start the game.

## Host it free on Render

1. Make a free GitHub account at github.com.
2. Create a new repository called `lowest-wins`, then choose **uploading an existing file**.
3. Upload all four files, then click **Commit changes**.
4. Make a free account at render.com. Sign up with GitHub so it can see your repository.
5. Click **New**, then **Web Service**, then pick `lowest-wins`. Fill in these settings:
   - Language: **Node**
   - Build command: `npm install`
   - Start command: `npm start`
   - Instance type: **Free**
6. Click **Deploy**. When it finishes, Render gives you a link like `https://lowest-wins.onrender.com`. Send that link to your friends.

## Good to know

- If nobody has used the free server for 15 minutes, it goes to sleep. The next visit can take up to a minute to load, so open the link a minute before you play.
- Games are kept in the server's memory. If Render restarts the server, any open game ends and you start a new one.
- If a player's phone drops out on their turn, the others can skip that turn after 30 seconds.

## Run it on your own computer

Install Node.js 18 or newer. Then run `node server.js` in this folder and open http://localhost:3000.
