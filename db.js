const { Pool, types } = require('pg');
const fs = require('fs');
const path = require('path');

types.setTypeParser(20, value => Number(value));

const pool = new Pool(process.env.DATABASE_URL ? { connectionString: process.env.DATABASE_URL } : {});

function parameterize(sql) {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`);
}

function createDatabase(client) {
  return {
    prepare(sql) {
      const text = parameterize(sql);
      return {
        async get(...values) {
          const result = await client.query(text, values);
          return result.rows[0];
        },
        async all(...values) {
          const result = await client.query(text, values);
          return result.rows;
        },
        async run(...values) {
          return client.query(text, values);
        }
      };
    },
    async transaction(callback) {
      const connection = await pool.connect();
      const transactionDb = createDatabase(connection);
      try {
        await connection.query('BEGIN');
        const result = await callback(transactionDb);
        await connection.query('COMMIT');
        return result;
      } catch (error) {
        try {
          await connection.query('ROLLBACK');
        } catch (rollbackError) {
          console.error('Failed to roll back PostgreSQL transaction:', rollbackError);
        }
        throw error;
      } finally {
        connection.release();
      }
    }
  };
}

const db = createDatabase(pool);

async function initializeDatabase() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required. Configure it in your environment or .env file.');
  }
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(schema);
}

module.exports = { db, initializeDatabase, pool };
