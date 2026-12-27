from pydantic_settings import BaseSettings

class Settings(BaseSettings):
    DATABASE_URL: str
    JWT_SECRET_KEY: str
    JWT_ALGORITHM: str
    JWT_EXPIRATION_TIME: int
    JWT_REFRESH_TOKEN_EXPIRE_SECONDS: int
    RESEND_API_KEY: str
    EMAIL_FROM: str
    MQTT_BROKER: str
    MQTT_PORT: int
    TOPIC_SENSOR_DATA: str
    TOPIC_MOSQUITO_COUNT: str
    MQTT_CLIENT_ID: str
    # Broker credentials. Empty = connect anonymously, which is how this ran
    # before the broker required a password to subscribe. Both must be set
    # once mosquitto.conf has a password_file, or the API connects as an
    # anonymous client and the ACL denies every subscription.
    MQTT_USERNAME: str = ""
    MQTT_PASSWORD: str = ""
    CORS_ORIGINS: str = "http://localhost:3000,https://mosquitosurveillancedashboard.website"
    # Log every SQL statement — set SQL_ECHO=true in .env when debugging locally.
    SQL_ECHO: bool = False
    # Swagger (/docs, /redoc, /openapi.json) maps every internal route. Set
    # API_DOCS=false in production; third parties use the dashboard's
    # /api-reference.html, which documents only /api/v1.
    API_DOCS: bool = True
    # Test stack only (docker-compose.test.yml sets it): nobody is asked for a
    # sign-in code, whatever the Settings page or the database say.
    TWO_FACTOR_DISABLED: bool = False

    class Config:
        env_file = ".env"

settings = Settings()